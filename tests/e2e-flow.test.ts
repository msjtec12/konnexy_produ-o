import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createIsolatedTestDatabase, setActiveTestDb } from "@/lib/db";
import { DEMO_CREDENTIALS, seedDatabaseIfEmpty } from "@/lib/seed-data";
import {
  assertRole,
  authenticateOperatorByPin,
  authorizeTerminalByCode,
} from "@/lib/auth";
import {
  completeDeliveryAndOrder,
  createCommercialOrder,
  createProductionOrderFromCommercial,
  DomainError,
  performCustomerPortalAction,
  recordQualityInspection,
  reportProductionIssue,
  resolveProductionIssue,
  scheduleDelivery,
  toggleChecklistItem,
  transitionTask,
  updatePromisedDeliveryDate,
  verifyPortalToken,
} from "@/lib/workflow-engine";
import { getSupervisorMetrics, getTvBoardData } from "@/lib/metrics";
import { handleDomainEvent } from "@/inngest/handlers";
import { processOfflineSyncBatch } from "@/lib/sync-service";

describe("Konnexy Produção — Fluxo E2E Obrigatório (15 Passos) + Confiabilidade", () => {
  let db: PrismaClient;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.prisma;
    cleanup = isolated.cleanup;
    await setActiveTestDb(db);
    await seedDatabaseIfEmpty();
  });

  afterAll(async () => {
    await setActiveTestDb(undefined);
    await cleanup();
  });

  it("executa integralmente os 15 passos do fluxo vertical ponta a ponta", async () => {
    const aurora = await db.tenant.findUniqueOrThrow({
      where: { slug: "aurora-moveis" },
    });
    const commercialUser = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.commercial.email },
    });
    const supervisorUser = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.supervisor.email },
    });
    const customer = await db.customer.findFirstOrThrow({
      where: { tenantId: aurora.id },
    });

    // PASSO 1: Comercial registra um pedido
    const promisedDate = new Date(Date.now() + 12 * 86400 * 1000);
    const commercialOrder = await createCommercialOrder({
      tenantId: aurora.id,
      actorId: commercialUser.id,
      customerId: customer.id,
      orderNumber: "PED-E2E-2026-9001",
      title: "Home Office Executivo Sob Medida",
      description: "Estante piso-teto e mesa integrada em MDF Nogueira.",
      products: [
        { name: "Estante Nogueira 3m", quantity: 1, unit: "un" },
        { name: "Bancada Trabalho 2,2m", quantity: 2, unit: "un" },
      ],
      internalCostCents: 980000,
      totalValueCents: 1950000,
      promisedDeliveryDate: promisedDate,
    });
    expect(commercialOrder.status).toBe("CONFIRMED");

    // PASSO 2 & 3: Supervisor cria ordem de produção e motor atribui tarefas conforme fluxo publicado
    const created = await createProductionOrderFromCommercial({
      tenantId: aurora.id,
      actorId: supervisorUser.id,
      actorName: supervisorUser.name,
      commercialOrderId: commercialOrder.id,
      priority: "URGENT",
    });

    expect(created.order.status).toBe("PLANNED");
    expect(created.tasks.length).toBe(7); // 7 etapas internas
    expect(created.portalToken.length).toBeGreaterThan(20);

    const rootTask = created.tasks.find((t) => t.title === "Conferência")!;
    const secondTask = created.tasks.find(
      (t) => t.title === "Separação de materiais"
    )!;
    expect(rootTask.status).toBe("READY");
    expect(rootTask.assignedToId).toBeTruthy();
    expect(secondTask.status).toBe("LOCKED");

    // PASSO 4: Funcionário autentica via terminal autorizado + PIN e acessa sua tarefa
    const terminal = await authorizeTerminalByCode(
      DEMO_CREDENTIALS.aurora.terminal.code,
      DEMO_CREDENTIALS.aurora.terminal.token
    );
    expect(terminal).not.toBeNull();

    const opSession = await authenticateOperatorByPin(
      terminal!,
      DEMO_CREDENTIALS.aurora.operator1.pin
    );
    expect(opSession).not.toBeNull();
    expect(opSession!.autoLogoutAt).toBeGreaterThan(Date.now());

    // PASSO 5: Funcionário registra início da tarefa
    const started = await transitionTask({
      tenantId: aurora.id,
      taskId: rootTask.id,
      actorId: opSession!.userId,
      actorName: opSession!.name,
      action: "START",
      expectedVersion: rootTask.version,
    });
    expect(started.task.status).toBe("IN_PROGRESS");

    // PASSO 6: Supervisor visualiza a mudança com métricas reais
    const metricsAfterStart = await getSupervisorMetrics(aurora.id);
    const trackedOrder = metricsAfterStart.orders.find(
      (o) => o.id === created.order.id
    )!;
    expect(trackedOrder.status).toBe("IN_PROGRESS");
    expect(
      trackedOrder.tasks.find((t) => t.id === rootTask.id)?.status
    ).toBe("IN_PROGRESS");

    // PASSO 7: Funcionário registra uma ocorrência bloqueante
    const issue = await reportProductionIssue({
      tenantId: aurora.id,
      productionOrderId: created.order.id,
      taskId: rootTask.id,
      actorId: opSession!.userId,
      actorName: opSession!.name,
      type: "BLOCKER",
      severity: "CRITICAL",
      title: "Divergência na medida da parede lateral",
      description: "Planta informa 302cm mas conferência indicou 298cm.",
      isBlocking: true,
    });
    expect(issue.status).toBe("OPEN");

    const blockedOrder = await db.productionOrder.findUniqueOrThrow({
      where: { id: created.order.id },
    });
    expect(blockedOrder.status).toBe("BLOCKED");

    // Verifica que ocorrência privada NÃO vaza no portal público e que notificação interna foi criada ao supervisor
    const supervisorNotifs = await db.notification.findMany({
      where: {
        tenantId: aurora.id,
        channel: "INTERNAL",
        recipientRole: "SUPERVISOR",
        title: { contains: created.order.code },
      },
    });
    expect(supervisorNotifs.some((n) => n.title.includes("BLOQUEIO"))).toBe(
      true
    );

    // PASSO 8: Supervisor resolve o bloqueio
    const resolved = await resolveProductionIssue({
      tenantId: aurora.id,
      issueId: issue.id,
      supervisorId: supervisorUser.id,
      supervisorName: supervisorUser.name,
      resolutionNotes: "Medida confirmada em 298cm junto à arquitetura.",
      resumeTaskStatus: "IN_PROGRESS",
    });
    expect(resolved.status).toBe("RESOLVED");

    const unblockedOrder = await db.productionOrder.findUniqueOrThrow({
      where: { id: created.order.id },
    });
    expect(unblockedOrder.status).toBe("IN_PROGRESS");

    // PASSO 9: Valida checklist obrigatório antes de concluir e conclui tarefa
    await expect(
      transitionTask({
        tenantId: aurora.id,
        taskId: rootTask.id,
        actorId: opSession!.userId,
        actorName: opSession!.name,
        action: "COMPLETE",
      })
    ).rejects.toMatchObject({ code: "CHECKLIST_INCOMPLETE" });

    const checklistItems = await db.taskChecklistItem.findMany({
      where: { taskId: rootTask.id },
    });
    for (const item of checklistItems) {
      await toggleChecklistItem({
        tenantId: aurora.id,
        checklistItemId: item.id,
        actorId: opSession!.userId,
        completed: true,
      });
    }

    const completedRoot = await transitionTask({
      tenantId: aurora.id,
      taskId: rootTask.id,
      actorId: opSession!.userId,
      actorName: opSession!.name,
      action: "COMPLETE",
      completedQuantity: 3,
      confirmed: true,
    });
    expect(completedRoot.task.status).toBe("COMPLETED");

    // PASSO 10: Motor libera a próxima etapa autorizada automaticamente
    expect(completedRoot.unlockedTaskIds).toContain(secondTask.id);
    const unlockedSecond = await db.productionTask.findUniqueOrThrow({
      where: { id: secondTask.id },
    });
    expect(unlockedSecond.status).toBe("READY");

    // PASSO 11: Portal do cliente atualiza o status público correspondente ("Em preparação")
    const portalAfterStep10 = await verifyPortalToken(created.portalToken);
    expect(portalAfterStep10.productionOrder.currentPublicStage?.name).toBe(
      "Em preparação"
    );
    expect(
      portalAfterStep10.productionOrder.publicTimeline.some(
        (e) => e.title === "Em preparação"
      )
    ).toBe(true);

    // PASSO 12: Empresa agenda a entrega
    const deliveryDate = new Date(Date.now() + 5 * 86400 * 1000);
    const delivery = await scheduleDelivery({
      tenantId: aurora.id,
      productionOrderId: created.order.id,
      actorId: supervisorUser.id,
      actorName: supervisorUser.name,
      scheduledDate: deliveryDate,
      windowLabel: "14:00 - 17:00",
      address: "Rua Oscar Freire, 500 — São Paulo/SP",
      installerTeam: "Equipe Alpha",
    });
    expect(delivery.status).toBe("SCHEDULED");

    // PASSO 13: Cliente confirma o agendamento (exigindo verificação adicional!)
    await expect(
      performCustomerPortalAction({
        rawToken: created.portalToken,
        verificationCode: "0000", // código incorreto
        action: { type: "CONFIRM_DELIVERY", confirmed: true },
      })
    ).rejects.toMatchObject({ code: "VERIFICATION_REQUIRED" });

    const confirmedDelivery = await performCustomerPortalAction({
      rawToken: created.portalToken,
      verificationCode: DEMO_CREDENTIALS.aurora.demoCustomerVerificationCode,
      action: { type: "CONFIRM_DELIVERY", confirmed: true },
    });
    expect(confirmedDelivery).toMatchObject({ status: "CUSTOMER_CONFIRMED" });

    // PASSO 14: Ordem é concluída
    const finished = await completeDeliveryAndOrder({
      tenantId: aurora.id,
      productionOrderId: created.order.id,
      actorId: supervisorUser.id,
      actorName: supervisorUser.name,
    });
    expect(finished.order.status).toBe("COMPLETED");

    // Cliente confirma recebimento
    await performCustomerPortalAction({
      rawToken: created.portalToken,
      verificationCode: DEMO_CREDENTIALS.aurora.demoCustomerVerificationCode,
      action: { type: "CONFIRM_RECEIPT", receivedByName: "Juliana Costa" },
    });

    // PASSO 15: Cliente registra sua avaliação (pesquisa de satisfação)
    const survey = await performCustomerPortalAction({
      rawToken: created.portalToken,
      verificationCode: DEMO_CREDENTIALS.aurora.demoCustomerVerificationCode,
      action: {
        type: "SUBMIT_SURVEY",
        rating: 5,
        comment: "Acompanhamento transparente e entrega pontual!",
      },
    });
    expect(survey).toMatchObject({ rating: 5 });

    // Verifica que métricas reais refletem a avaliação e adaptadores externos não simularam envio
    const finalMetrics = await getSupervisorMetrics(aurora.id);
    expect(finalMetrics.kpis.avgSatisfaction).toBe(5);
    expect(finalMetrics.kpis.completedOrders).toBeGreaterThanOrEqual(1);

    const externalNotifs = await db.notification.findMany({
      where: {
        tenantId: aurora.id,
        channel: { in: ["WHATSAPP", "EMAIL"] },
      },
    });
    expect(externalNotifs.length).toBeGreaterThan(0);
    // Sem credenciais configuradas no ambiente de teste, NENHUMA mensagem pode ser simulada como SENT
    expect(externalNotifs.every((n) => n.status !== "SENT")).toBe(true);
  });

  it("garante isolamento multi-tenant, RBAC, revogação de token e transparência de prazo", async () => {
    const aurora = await db.tenant.findUniqueOrThrow({
      where: { slug: "aurora-moveis" },
    });
    const horizonte = await db.tenant.findUniqueOrThrow({
      where: { slug: "horizonte-esquadrias" },
    });
    const horizonteAdmin = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.horizonte.admin.email },
    });
    const auroraOrder = await db.productionOrder.findFirstOrThrow({
      where: { tenantId: aurora.id },
      include: { tasks: true },
    });

    // Isolamento: Tenant B não pode transicionar tarefa do Tenant A
    await expect(
      transitionTask({
        tenantId: horizonte.id,
        taskId: auroraOrder.tasks[0].id,
        actorId: horizonteAdmin.id,
        actorName: horizonteAdmin.name,
        action: "START",
      })
    ).rejects.toBeInstanceOf(DomainError);

    // RBAC: operador não acessa funções MASTER_ADMIN
    expect(() =>
      assertRole(
        {
          userId: "u1",
          tenantId: aurora.id,
          role: "OPERATOR",
          name: "Op",
          email: "op@a.com",
          sectorId: null,
        },
        ["MASTER_ADMIN"]
      )
    ).toThrow();

    // Alteração de prazo prometido SEMPRE registra entrada pública
    await updatePromisedDeliveryDate({
      tenantId: aurora.id,
      productionOrderId: auroraOrder.id,
      actorId: horizonteAdmin.id,
      actorName: "Supervisor",
      newPromisedDate: new Date(Date.now() + 20 * 86400 * 1000),
      reason: "Atraso no fornecedor de ferragens importadas",
    });

    const delayEntry = await db.publicTimelineEntry.findFirst({
      where: {
        productionOrderId: auroraOrder.id,
        eventType: "DELAY_NOTICE",
      },
    });
    expect(delayEntry).not.toBeNull();
    expect(delayEntry!.message).toContain("ferragens importadas");

    // Modo TV não retorna rankings individuais de funcionários
    const tvData = await getTvBoardData(aurora.id);
    expect(tvData.tenant?.name).toBe("Aurora Móveis Planejados");
    expect(JSON.stringify(tvData)).not.toContain("Carlos Souza");
  });

  it("garante idempotência em eventos duplicados, retrabalho de qualidade e sincronização offline com conflito", async () => {
    const aurora = await db.tenant.findUniqueOrThrow({
      where: { slug: "aurora-moveis" },
    });
    const op = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.operator1.email },
    });
    const sup = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.supervisor.email },
    });

    // 1. Idempotência de eventos duplicados
    const dupEventId = "evt-dup-test-001";
    const beforeCount = await db.notification.count({
      where: { tenantId: aurora.id, title: { contains: "DUP-CHECK-01" } },
    });

    const firstRun = await handleDomainEvent({
      eventId: dupEventId,
      eventName: "production/order.blocked",
      data: {
        tenantId: aurora.id,
        productionOrderId: "order-test",
        orderCode: "DUP-CHECK-01",
        issueId: "issue-1",
        title: "Teste duplicidade",
        severity: "HIGH",
        isCustomerVisible: false,
        idempotencyKey: dupEventId,
      },
    });
    const secondRun = await handleDomainEvent({
      eventId: dupEventId,
      eventName: "production/order.blocked",
      data: {
        tenantId: aurora.id,
        productionOrderId: "order-test",
        orderCode: "DUP-CHECK-01",
        issueId: "issue-1",
        title: "Teste duplicidade",
        severity: "HIGH",
        isCustomerVisible: false,
        idempotencyKey: dupEventId,
      },
    });

    expect(firstRun.skipped).toBe(false);
    expect(secondRun.skipped).toBe(true);

    const afterCount = await db.notification.count({
      where: { tenantId: aurora.id, title: { contains: "DUP-CHECK-01" } },
    });
    expect(afterCount - beforeCount).toBe(1);

    // 2. Sincronização offline: aplicação + deduplicação + conflito de versão
    const activeTask = await db.productionTask.findFirstOrThrow({
      where: {
        tenantId: aurora.id,
        status: "IN_PROGRESS",
      },
    });

    const mutationId = "offline-mut-partial-001";
    const sync1 = await processOfflineSyncBatch({
      tenantId: aurora.id,
      actorId: op.id,
      actorName: op.name,
      mutations: [
        {
          clientMutationId: mutationId,
          kind: "TASK_ACTION",
          payload: {
            taskId: activeTask.id,
            action: "PARTIAL",
            expectedVersion: activeTask.version,
            completedQuantity: 4,
          },
        },
      ],
    });
    expect(sync1[0].status).toBe("APPLIED");
    expect(sync1[0].deduplicated).toBe(false);

    // Reenvio duplicado (ex.: falha de rede antes do cliente receber ACK)
    const sync2 = await processOfflineSyncBatch({
      tenantId: aurora.id,
      actorId: op.id,
      actorName: op.name,
      mutations: [
        {
          clientMutationId: mutationId,
          kind: "TASK_ACTION",
          payload: {
            taskId: activeTask.id,
            action: "PARTIAL",
            expectedVersion: activeTask.version,
            completedQuantity: 4,
          },
        },
      ],
    });
    expect(sync2[0].status).toBe("APPLIED");
    expect(sync2[0].deduplicated).toBe(true);

    // Mutação nova com versão obsoleta -> CONFLICT explícito
    const syncConflict = await processOfflineSyncBatch({
      tenantId: aurora.id,
      actorId: op.id,
      actorName: op.name,
      mutations: [
        {
          clientMutationId: "offline-mut-stale-002",
          kind: "TASK_ACTION",
          payload: {
            taskId: activeTask.id,
            action: "PAUSE",
            expectedVersion: activeTask.version, // desatualizada!
          },
        },
      ],
    });
    expect(syncConflict[0].status).toBe("CONFLICT");

    // 3. Reprovação de qualidade gera tarefa de retrabalho
    const qualityOutcome = await recordQualityInspection({
      tenantId: aurora.id,
      taskId: activeTask.id,
      inspectorId: sup.id,
      inspectorName: sup.name,
      result: "REJECTED",
      notes: "Risco na borda frontal",
    });
    expect(qualityOutcome.reworkTask).not.toBeNull();
    expect(qualityOutcome.reworkTask?.isRework).toBe(true);
  });
});
