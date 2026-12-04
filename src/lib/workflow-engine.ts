import type {
  IssueSeverity,
  IssueType,
  PriorityLevel,
  QualityResult,
  TaskStatus,
} from "@/generated/prisma/client";
import { getDb } from "./db";
import { generateSecureToken, sha256 } from "./crypto";
import { dispatchPendingOutboxEvents, enqueueOutboxEvent } from "./outbox";

export class DomainError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    status = 400,
    code = "DOMAIN_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "DomainError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ProductItemInput {
  name: string;
  sku?: string;
  quantity: number;
  unit: string;
  specs?: string;
}

export async function createCommercialOrder(params: {
  tenantId: string;
  actorId: string;
  customerId: string;
  orderNumber: string;
  title: string;
  description?: string;
  products: ProductItemInput[];
  internalCostCents?: number;
  totalValueCents?: number;
  promisedDeliveryDate: Date;
}) {
  const db = await getDb();

  const customer = await db.customer.findFirst({
    where: { id: params.customerId, tenantId: params.tenantId },
  });
  if (!customer) {
    throw new DomainError(
      "Cliente não encontrado nesta empresa.",
      404,
      "CUSTOMER_NOT_FOUND"
    );
  }

  return db.commercialOrder.create({
    data: {
      tenantId: params.tenantId,
      customerId: params.customerId,
      orderNumber: params.orderNumber.trim(),
      title: params.title.trim(),
      description: params.description?.trim() || null,
      productsJson: JSON.stringify(params.products),
      internalCostCents: params.internalCostCents ?? 0,
      totalValueCents: params.totalValueCents ?? 0,
      promisedDeliveryDate: params.promisedDeliveryDate,
      status: "CONFIRMED",
      createdById: params.actorId,
    },
    include: { customer: true },
  });
}

export async function createProductionOrderFromCommercial(params: {
  tenantId: string;
  actorId: string;
  actorName: string;
  commercialOrderId: string;
  workflowTemplateId?: string;
  priority?: PriorityLevel;
  estimatedCompletionDate?: Date;
  portalTokenExpiresInDays?: number;
  assigneeOverrides?: Record<string, string>; // stageNodeId -> userId
}) {
  const db = await getDb();

  const commercialOrder = await db.commercialOrder.findFirst({
    where: { id: params.commercialOrderId, tenantId: params.tenantId },
    include: { productionOrder: true, customer: true },
  });

  if (!commercialOrder) {
    throw new DomainError(
      "Pedido comercial não encontrado.",
      404,
      "COMMERCIAL_ORDER_NOT_FOUND"
    );
  }
  if (commercialOrder.productionOrder) {
    throw new DomainError(
      "Este pedido comercial já possui uma ordem de produção vinculada.",
      409,
      "PRODUCTION_ORDER_EXISTS"
    );
  }

  const workflow = await db.workflowTemplate.findFirst({
    where: {
      tenantId: params.tenantId,
      status: "PUBLISHED",
      ...(params.workflowTemplateId
        ? { id: params.workflowTemplateId }
        : { isDefault: true }),
    },
    include: {
      nodes: true,
      edges: true,
      publicStages: { orderBy: { orderIndex: "asc" } },
    },
  });

  if (!workflow || workflow.nodes.length === 0) {
    throw new DomainError(
      "Nenhum fluxo de produção publicado com etapas encontrado para esta empresa.",
      400,
      "WORKFLOW_NOT_PUBLISHED"
    );
  }

  const operators = await db.user.findMany({
    where: {
      tenantId: params.tenantId,
      active: true,
      role: { in: ["OPERATOR", "SUPERVISOR"] },
    },
    orderBy: { createdAt: "asc" },
  });

  const incomingCount = new Map<string, number>();
  for (const node of workflow.nodes) incomingCount.set(node.id, 0);
  for (const edge of workflow.edges) {
    incomingCount.set(
      edge.targetNodeId,
      (incomingCount.get(edge.targetNodeId) ?? 0) + 1
    );
  }

  const products: ProductItemInput[] = JSON.parse(
    commercialOrder.productsJson || "[]"
  );
  const totalQuantity = Math.max(
    1,
    products.reduce((acc, item) => acc + Math.max(1, Number(item.quantity || 1)), 0)
  );

  const countExisting = await db.productionOrder.count({
    where: { tenantId: params.tenantId },
  });
  const year = new Date().getFullYear();
  const code = `OP-${year}-${String(countExisting + 1).padStart(4, "0")}`;
  const qrCodePayload = `KONNEXY:OP:${params.tenantId}:${code}:${generateSecureToken(6)}`;
  const rawPortalToken = generateSecureToken(24);
  const tokenHash = sha256(rawPortalToken);
  const expiresAt = new Date(
    Date.now() + (params.portalTokenExpiresInDays ?? 90) * 24 * 60 * 60 * 1000
  );

  const initialPublicStage = workflow.publicStages[0] ?? null;

  const result = await db.$transaction(async (tx) => {
    const order = await tx.productionOrder.create({
      data: {
        tenantId: params.tenantId,
        commercialOrderId: commercialOrder.id,
        workflowTemplateId: workflow.id,
        code,
        qrCodePayload,
        status: "PLANNED",
        priority: params.priority ?? "NORMAL",
        currentPublicStageId: initialPublicStage?.id ?? null,
        plannedStartDate: new Date(),
        estimatedCompletionDate:
          params.estimatedCompletionDate ?? commercialOrder.promisedDeliveryDate,
        promisedDeliveryDate: commercialOrder.promisedDeliveryDate,
        createdById: params.actorId,
      },
    });

    await tx.commercialOrder.update({
      where: { id: commercialOrder.id },
      data: { status: "IN_PRODUCTION" },
    });

    await tx.customerPortalToken.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        tokenHash,
        expiresAt,
      },
    });

    if (initialPublicStage) {
      await tx.publicTimelineEntry.create({
        data: {
          tenantId: params.tenantId,
          productionOrderId: order.id,
          publicStageId: initialPublicStage.id,
          title: initialPublicStage.name,
          message:
            initialPublicStage.description ||
            `Ordem ${code} confirmada e planejada para produção.`,
          eventType: "STAGE_UPDATE",
        },
      });
    }

    const createdTasks = [];
    for (const node of workflow.nodes) {
      const isRoot = (incomingCount.get(node.id) ?? 0) === 0;
      const overrideUserId = params.assigneeOverrides?.[node.id];
      const sectorOperator =
        operators.find((op) => op.id === overrideUserId) ??
        operators.find((op) => op.sectorId && op.sectorId === node.sectorId) ??
        operators[0] ??
        null;

      const task = await tx.productionTask.create({
        data: {
          tenantId: params.tenantId,
          productionOrderId: order.id,
          stageNodeId: node.id,
          sectorId: node.sectorId,
          title: node.name,
          status: isRoot ? "READY" : "LOCKED",
          priority: params.priority ?? "NORMAL",
          assignedToId: sectorOperator?.id ?? null,
          plannedQuantity: totalQuantity,
          completedQuantity: 0,
          dueDate: commercialOrder.promisedDeliveryDate,
        },
      });

      const defaultChecklist: string[] = JSON.parse(
        node.defaultChecklistJson || "[]"
      );
      if (defaultChecklist.length > 0) {
        await tx.taskChecklistItem.createMany({
          data: defaultChecklist.map((label) => ({
            tenantId: params.tenantId,
            taskId: task.id,
            label,
            required: true,
            completed: false,
          })),
        });
      }

      if (isRoot) {
        await enqueueOutboxEvent(tx, {
          tenantId: params.tenantId,
          eventName: "production/task.assigned",
          idempotencyKey: `task-assigned:${task.id}:v1`,
          data: {
            tenantId: params.tenantId,
            productionOrderId: order.id,
            taskId: task.id,
            taskTitle: task.title,
            assigneeId: task.assignedToId,
            sectorId: task.sectorId,
            idempotencyKey: `task-assigned:${task.id}:v1`,
          },
        });
      }

      createdTasks.push(task);
    }

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: "ORDER_CREATED",
        fromStatus: null,
        toStatus: "PLANNED",
        metadataJson: JSON.stringify({
          workflowTemplateId: workflow.id,
          tasksCount: createdTasks.length,
        }),
      },
    });

    await enqueueOutboxEvent(tx, {
      tenantId: params.tenantId,
      eventName: "production/order.created",
      idempotencyKey: `order-created:${order.id}`,
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        commercialOrderId: commercialOrder.id,
        orderCode: order.code,
        customerId: commercialOrder.customerId,
        idempotencyKey: `order-created:${order.id}`,
      },
    });

    return { order, tasks: createdTasks };
  });

  await dispatchPendingOutboxEvents();

  return {
    ...result,
    portalToken: rawPortalToken,
    portalPath: `/acompanhar/${rawPortalToken}`,
  };
}

export async function transitionTask(params: {
  tenantId: string;
  taskId: string;
  actorId: string;
  actorName: string;
  action: "START" | "PAUSE" | "RESUME" | "COMPLETE" | "PARTIAL";
  expectedVersion?: number;
  completedQuantity?: number;
  pauseReason?: string;
  confirmed?: boolean;
}) {
  const db = await getDb();

  const task = await db.productionTask.findFirst({
    where: { id: params.taskId, tenantId: params.tenantId },
    include: {
      checklistItems: true,
      stageNode: { include: { publicStage: true } },
      productionOrder: {
        include: {
          commercialOrder: true,
          currentPublicStage: true,
        },
      },
    },
  });

  if (!task) {
    throw new DomainError("Tarefa não encontrada.", 404, "TASK_NOT_FOUND");
  }

  if (
    typeof params.expectedVersion === "number" &&
    task.version !== params.expectedVersion
  ) {
    throw new DomainError(
      "Conflito de versão: esta tarefa foi atualizada por outro usuário no servidor.",
      409,
      "VERSION_CONFLICT",
      {
        serverVersion: task.version,
        serverStatus: task.status,
        serverCompletedQuantity: task.completedQuantity,
      }
    );
  }

  if (task.productionOrder.status === "CANCELLED") {
    throw new DomainError(
      "Esta ordem de produção foi cancelada e não aceita novas movimentações.",
      409,
      "ORDER_CANCELLED"
    );
  }

  if (task.productionOrder.status === "BLOCKED") {
    throw new DomainError(
      "A ordem de produção está bloqueada. Aguarde a resolução do supervisor.",
      409,
      "ORDER_BLOCKED"
    );
  }

  if (task.status === "LOCKED") {
    throw new DomainError(
      "Esta etapa ainda está bloqueada aguardando etapas anteriores.",
      409,
      "TASK_LOCKED"
    );
  }

  if (task.status === "BLOCKED") {
    throw new DomainError(
      "Esta tarefa está bloqueada por uma ocorrência aberta.",
      409,
      "TASK_BLOCKED"
    );
  }

  if (task.status === "COMPLETED") {
    throw new DomainError(
      "Esta tarefa já foi concluída.",
      409,
      "TASK_ALREADY_COMPLETED"
    );
  }

  const now = new Date();
  let nextStatus: TaskStatus = task.status;
  let nextCompletedQty =
    typeof params.completedQuantity === "number"
      ? Math.max(0, Math.min(task.plannedQuantity, params.completedQuantity))
      : task.completedQuantity;
  let nextIsPartial = task.isPartial;
  let additionalSeconds = 0;

  if (params.action === "START") {
    if (task.status !== "READY" && task.status !== "PAUSED") {
      throw new DomainError(
        `Não é possível iniciar tarefa no status ${task.status}.`,
        409,
        "INVALID_TRANSITION"
      );
    }
    nextStatus = "IN_PROGRESS";
  } else if (params.action === "RESUME") {
    if (task.status !== "PAUSED") {
      throw new DomainError(
        "Somente tarefas pausadas podem ser retomadas.",
        409,
        "INVALID_TRANSITION"
      );
    }
    nextStatus = "IN_PROGRESS";
  } else if (params.action === "PAUSE") {
    if (task.status !== "IN_PROGRESS") {
      throw new DomainError(
        "Somente tarefas em andamento podem ser pausadas.",
        409,
        "INVALID_TRANSITION"
      );
    }
    nextStatus = "PAUSED";
    if (task.startedAt) {
      additionalSeconds = Math.max(
        0,
        Math.floor((now.getTime() - task.startedAt.getTime()) / 1000)
      );
    }
  } else if (params.action === "PARTIAL") {
    if (task.status !== "IN_PROGRESS" && task.status !== "PAUSED") {
      throw new DomainError(
        "Inicie a tarefa antes de registrar conclusão parcial.",
        409,
        "INVALID_TRANSITION"
      );
    }
    if (typeof params.completedQuantity !== "number" || params.completedQuantity <= 0) {
      throw new DomainError(
        "Informe uma quantidade realizada válida para conclusão parcial.",
        400,
        "INVALID_QUANTITY"
      );
    }
    nextIsPartial = nextCompletedQty < task.plannedQuantity;
  } else if (params.action === "COMPLETE") {
    if (task.status !== "IN_PROGRESS" && task.status !== "PAUSED") {
      throw new DomainError(
        "A tarefa precisa ser iniciada antes de ser concluída.",
        409,
        "INVALID_TRANSITION"
      );
    }
    const pendingRequired = task.checklistItems.filter(
      (item) => item.required && !item.completed
    );
    if (pendingRequired.length > 0) {
      throw new DomainError(
        `Existem ${pendingRequired.length} item(ns) obrigatório(s) de checklist pendente(s).`,
        422,
        "CHECKLIST_INCOMPLETE",
        { pendingItems: pendingRequired.map((i) => i.label) }
      );
    }
    if (task.stageNode.requiresConfirmation && params.confirmed === false) {
      throw new DomainError(
        "Esta movimentação exige confirmação explícita do operador.",
        422,
        "CONFIRMATION_REQUIRED"
      );
    }
    nextStatus = "COMPLETED";
    if (typeof params.completedQuantity !== "number" && nextCompletedQty === 0) {
      nextCompletedQty = task.plannedQuantity;
    }
    nextIsPartial = nextCompletedQty < task.plannedQuantity;
    if (task.startedAt) {
      additionalSeconds = Math.max(
        0,
        Math.floor((now.getTime() - task.startedAt.getTime()) / 1000)
      );
    }
  }

  const outcome = await db.$transaction(async (tx) => {
    // Atualização otimista atômica com trava de versão e status no PostgreSQL:
    // impede conclusão duplicada ou condição de corrida entre dois funcionários.
    const atomicUpdate = await tx.productionTask.updateMany({
      where: {
        id: task.id,
        tenantId: params.tenantId,
        version: task.version,
        status: task.status,
      },
      data: {
        status: nextStatus,
        completedQuantity: nextCompletedQty,
        isPartial: nextIsPartial,
        startedAt:
          params.action === "START" || params.action === "RESUME"
            ? now
            : task.startedAt,
        pausedAt: params.action === "PAUSE" ? now : task.pausedAt,
        completedAt: params.action === "COMPLETE" ? now : task.completedAt,
        totalActiveSeconds: task.totalActiveSeconds + additionalSeconds,
        version: { increment: 1 },
      },
    });

    if (atomicUpdate.count === 0) {
      throw new DomainError(
        "Conflito de concorrência: esta tarefa foi alterada simultaneamente por outro usuário.",
        409,
        "CONCURRENT_MODIFICATION"
      );
    }

    const updatedTask = await tx.productionTask.findUniqueOrThrow({
      where: { id: task.id },
      include: { stageNode: { include: { publicStage: true } } },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: task.productionOrderId,
        taskId: task.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: `TASK_${params.action}`,
        fromStatus: task.status,
        toStatus: nextStatus,
        confirmed: params.confirmed ?? true,
        metadataJson: JSON.stringify({
          completedQuantity: nextCompletedQty,
          plannedQuantity: task.plannedQuantity,
          pauseReason: params.pauseReason ?? null,
        }),
      },
    });

    const unlockedTaskIds: string[] = [];
    let publicStageUpdatedTo: { id: string; name: string } | null = null;

    // Se a tarefa começou e a ordem estava PLANNED, promove ordem para IN_PROGRESS
    if (
      (params.action === "START" || params.action === "RESUME") &&
      task.productionOrder.status === "PLANNED"
    ) {
      await tx.productionOrder.update({
        where: { id: task.productionOrderId },
        data: { status: "IN_PROGRESS" },
      });
    }

    // Se a tarefa iniciou e tem etapa pública diferente da atual + regra notifyCustomerOnEnter
    if (
      params.action === "START" &&
      task.stageNode.publicStage &&
      task.stageNode.publicStage.id !== task.productionOrder.currentPublicStageId
    ) {
      const pubStage = task.stageNode.publicStage;
      await tx.productionOrder.update({
        where: { id: task.productionOrderId },
        data: { currentPublicStageId: pubStage.id },
      });
      await tx.publicTimelineEntry.create({
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          publicStageId: pubStage.id,
          title: pubStage.name,
          message:
            pubStage.description ||
            `Seu pedido avançou para a etapa "${pubStage.name}".`,
          eventType: "STAGE_UPDATE",
        },
      });
      publicStageUpdatedTo = { id: pubStage.id, name: pubStage.name };

      if (task.stageNode.notifyCustomerOnEnter || pubStage.notifyCustomerByDefault) {
        const key = `customer-status:${task.productionOrderId}:${pubStage.id}:enter`;
        await enqueueOutboxEvent(tx, {
          tenantId: params.tenantId,
          eventName: "customer/status.updated",
          idempotencyKey: key,
          data: {
            tenantId: params.tenantId,
            productionOrderId: task.productionOrderId,
            orderCode: task.productionOrder.code,
            customerId: task.productionOrder.commercialOrder.customerId,
            publicStageName: pubStage.name,
            message:
              pubStage.description ||
              `Seu pedido avançou para a etapa "${pubStage.name}".`,
            reason: "STAGE_CHANGE",
            idempotencyKey: key,
          },
        });
      }
    }

    if (params.action === "START" || params.action === "RESUME") {
      const key = `task-started:${task.id}:v${updatedTask.version}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "production/task.started",
        idempotencyKey: key,
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          taskId: task.id,
          taskTitle: task.title,
          actorId: params.actorId,
          actorName: params.actorName,
          idempotencyKey: key,
        },
      });
    }

    if (params.action === "PAUSE") {
      const key = `task-paused:${task.id}:v${updatedTask.version}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "production/task.paused",
        idempotencyKey: key,
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          taskId: task.id,
          taskTitle: task.title,
          actorId: params.actorId,
          reason: params.pauseReason,
          idempotencyKey: key,
        },
      });
    }

    if (params.action === "COMPLETE") {
      // Libera próximas etapas cujas predecessoras estejam todas COMPLETED
      const edges = await tx.workflowStageEdge.findMany({
        where: {
          tenantId: params.tenantId,
          workflowTemplateId: task.productionOrder.workflowTemplateId,
        },
      });

      const allOrderTasks = await tx.productionTask.findMany({
        where: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          isRework: false,
        },
        include: { stageNode: { include: { publicStage: true } } },
      });

      const outgoingTargets = edges
        .filter((e) => e.sourceNodeId === task.stageNodeId)
        .map((e) => e.targetNodeId);

      for (const targetNodeId of outgoingTargets) {
        const requiredPredecessors = edges
          .filter((e) => e.targetNodeId === targetNodeId)
          .map((e) => e.sourceNodeId);

        const allPredecessorsDone = requiredPredecessors.every((predNodeId) =>
          allOrderTasks.some(
            (t) => t.stageNodeId === predNodeId && t.status === "COMPLETED"
          )
        );

        if (allPredecessorsDone) {
          const targetTask = allOrderTasks.find(
            (t) => t.stageNodeId === targetNodeId && t.status === "LOCKED"
          );
          if (targetTask) {
            await tx.productionTask.update({
              where: { id: targetTask.id },
              data: { status: "READY", version: { increment: 1 } },
            });
            unlockedTaskIds.push(targetTask.id);

            const assignKey = `task-assigned:${targetTask.id}:unlocked`;
            await enqueueOutboxEvent(tx, {
              tenantId: params.tenantId,
              eventName: "production/task.assigned",
              idempotencyKey: assignKey,
              data: {
                tenantId: params.tenantId,
                productionOrderId: task.productionOrderId,
                taskId: targetTask.id,
                taskTitle: targetTask.title,
                assigneeId: targetTask.assignedToId,
                sectorId: targetTask.sectorId,
                idempotencyKey: assignKey,
              },
            });

            // Atualiza status público se o novo nó desbloqueado mapeia para nova etapa pública
            const nextPub = targetTask.stageNode.publicStage;
            if (
              nextPub &&
              nextPub.id !== task.productionOrder.currentPublicStageId &&
              nextPub.id !== publicStageUpdatedTo?.id
            ) {
              await tx.productionOrder.update({
                where: { id: task.productionOrderId },
                data: { currentPublicStageId: nextPub.id },
              });
              await tx.publicTimelineEntry.create({
                data: {
                  tenantId: params.tenantId,
                  productionOrderId: task.productionOrderId,
                  publicStageId: nextPub.id,
                  title: nextPub.name,
                  message:
                    nextPub.description ||
                    `Etapa concluída e pedido avançou para "${nextPub.name}".`,
                  eventType: "STAGE_UPDATE",
                },
              });
              publicStageUpdatedTo = { id: nextPub.id, name: nextPub.name };

              if (
                targetTask.stageNode.notifyCustomerOnEnter ||
                nextPub.notifyCustomerByDefault
              ) {
                const statusKey = `customer-status:${task.productionOrderId}:${nextPub.id}`;
                await enqueueOutboxEvent(tx, {
                  tenantId: params.tenantId,
                  eventName: "customer/status.updated",
                  idempotencyKey: statusKey,
                  data: {
                    tenantId: params.tenantId,
                    productionOrderId: task.productionOrderId,
                    orderCode: task.productionOrder.code,
                    customerId: task.productionOrder.commercialOrder.customerId,
                    publicStageName: nextPub.name,
                    message:
                      nextPub.description ||
                      `Seu pedido avançou para "${nextPub.name}".`,
                    reason: "STAGE_CHANGE",
                    idempotencyKey: statusKey,
                  },
                });
              }
            }
          }
        }
      }

      // Verifica se todas as tarefas da ordem (incluindo retrabalho) estão concluídas
      const remainingOpen = await tx.productionTask.count({
        where: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          status: { not: "COMPLETED" },
        },
      });

      if (remainingOpen === 0) {
        await tx.productionOrder.update({
          where: { id: task.productionOrderId },
          data: { status: "READY_FOR_DELIVERY" },
        });
      }

      const compKey = `task-completed:${task.id}:v${updatedTask.version}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "production/task.completed",
        idempotencyKey: compKey,
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          taskId: task.id,
          taskTitle: task.title,
          actorId: params.actorId,
          unlockedTaskIds,
          idempotencyKey: compKey,
        },
      });
    }

    return {
      task: updatedTask,
      unlockedTaskIds,
      publicStageUpdatedTo,
    };
  });

  await dispatchPendingOutboxEvents();
  return outcome;
}

export async function toggleChecklistItem(params: {
  tenantId: string;
  taskId?: string;
  checklistItemId: string;
  actorId: string;
  completed: boolean;
}) {
  const db = await getDb();
  const item = await db.taskChecklistItem.findFirst({
    where: {
      id: params.checklistItemId,
      tenantId: params.tenantId,
      ...(params.taskId ? { taskId: params.taskId } : {}),
    },
    include: {
      task: {
        select: { status: true, productionOrder: { select: { status: true } } },
      },
    },
  });
  if (!item) {
    throw new DomainError(
      "Item de checklist não encontrado.",
      404,
      "CHECKLIST_ITEM_NOT_FOUND"
    );
  }
  if (
    item.task.status === "COMPLETED" ||
    item.task.productionOrder.status === "CANCELLED"
  ) {
    throw new DomainError(
      "Não é possível alterar checklist de uma tarefa concluída ou ordem cancelada.",
      409,
      "CHECKLIST_LOCKED"
    );
  }

  return db.taskChecklistItem.update({
    where: { id: item.id },
    data: {
      completed: params.completed,
      completedAt: params.completed ? new Date() : null,
      completedById: params.completed ? params.actorId : null,
    },
  });
}

export async function cancelProductionOrder(params: {
  tenantId: string;
  productionOrderId: string;
  actorId: string;
  actorName: string;
  reason: string;
}) {
  const db = await getDb();
  const order = await db.productionOrder.findFirst({
    where: { id: params.productionOrderId, tenantId: params.tenantId },
  });
  if (!order) {
    throw new DomainError("Ordem não encontrada.", 404, "ORDER_NOT_FOUND");
  }
  if (order.status === "COMPLETED") {
    throw new DomainError(
      "Não é possível cancelar uma ordem já concluída.",
      409,
      "ORDER_ALREADY_COMPLETED"
    );
  }
  if (order.status === "CANCELLED") {
    throw new DomainError("Ordem já está cancelada.", 409, "ORDER_CANCELLED");
  }

  return db.$transaction(async (tx) => {
    const cancelled = await tx.productionOrder.update({
      where: { id: order.id },
      data: { status: "CANCELLED" },
    });

    await tx.commercialOrder.update({
      where: { id: order.commercialOrderId },
      data: { status: "CANCELLED" },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: "ORDER_CANCELLED",
        fromStatus: order.status,
        toStatus: "CANCELLED",
        metadataJson: JSON.stringify({ reason: params.reason.trim() }),
      },
    });

    return cancelled;
  });
}

export async function reportProductionIssue(params: {
  tenantId: string;
  productionOrderId: string;
  taskId?: string | null;
  actorId: string;
  actorName: string;
  type: IssueType;
  severity: IssueSeverity;
  title: string;
  description: string;
  isBlocking: boolean;
}) {
  const db = await getDb();
  const order = await db.productionOrder.findFirst({
    where: { id: params.productionOrderId, tenantId: params.tenantId },
    include: { commercialOrder: true, currentPublicStage: true },
  });
  if (!order) {
    throw new DomainError("Ordem não encontrada.", 404, "ORDER_NOT_FOUND");
  }

  let exposeToCustomer = false;
  if (params.taskId) {
    const task = await db.productionTask.findFirst({
      where: { id: params.taskId, tenantId: params.tenantId },
      include: { stageNode: true },
    });
    if (task?.stageNode.exposeBlockersToCustomer && params.isBlocking) {
      exposeToCustomer = true;
    }
  }

  const issue = await db.$transaction(async (tx) => {
    const created = await tx.productionIssue.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        taskId: params.taskId ?? null,
        reportedById: params.actorId,
        type: params.type,
        severity: params.severity,
        title: params.title.trim(),
        description: params.description.trim(),
        status: "OPEN",
        isBlocking: params.isBlocking,
        isCustomerVisible: exposeToCustomer,
      },
    });

    if (params.isBlocking) {
      await tx.productionOrder.update({
        where: { id: order.id },
        data: { status: "BLOCKED" },
      });
      if (params.taskId) {
        await tx.productionTask.update({
          where: { id: params.taskId },
          data: { status: "BLOCKED", version: { increment: 1 } },
        });
      }

      const key = `order-blocked:${created.id}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "production/order.blocked",
        idempotencyKey: key,
        data: {
          tenantId: params.tenantId,
          productionOrderId: order.id,
          orderCode: order.code,
          issueId: created.id,
          taskId: params.taskId ?? null,
          title: created.title,
          severity: created.severity,
          isCustomerVisible: exposeToCustomer,
          idempotencyKey: key,
        },
      });

      if (exposeToCustomer) {
        await tx.publicTimelineEntry.create({
          data: {
            tenantId: params.tenantId,
            productionOrderId: order.id,
            publicStageId: order.currentPublicStageId,
            title: "Ajuste em andamento",
            message:
              "Nossa equipe identificou uma pendência técnica e já está atuando na resolução.",
            eventType: "BLOCKER_NOTICE",
          },
        });
      }
    }

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        taskId: params.taskId ?? null,
        actorId: params.actorId,
        actorName: params.actorName,
        action: params.isBlocking ? "ISSUE_BLOCKING_REPORTED" : "SUPPORT_REQUESTED",
        fromStatus: order.status,
        toStatus: params.isBlocking ? "BLOCKED" : order.status,
        metadataJson: JSON.stringify({
          issueId: created.id,
          type: created.type,
          severity: created.severity,
          title: created.title,
        }),
      },
    });

    return created;
  });

  await dispatchPendingOutboxEvents();
  return issue;
}

export async function resolveProductionIssue(params: {
  tenantId: string;
  issueId: string;
  supervisorId: string;
  supervisorName: string;
  resolutionNotes: string;
  resumeTaskStatus?: "IN_PROGRESS" | "READY" | "PAUSED";
}) {
  const db = await getDb();
  const issue = await db.productionIssue.findFirst({
    where: { id: params.issueId, tenantId: params.tenantId },
    include: { productionOrder: true, task: true },
  });

  if (!issue) {
    throw new DomainError("Ocorrência não encontrada.", 404, "ISSUE_NOT_FOUND");
  }
  if (issue.status === "RESOLVED") {
    throw new DomainError("Ocorrência já está resolvida.", 409, "ISSUE_ALREADY_RESOLVED");
  }

  const resolved = await db.$transaction(async (tx) => {
    const updatedIssue = await tx.productionIssue.update({
      where: { id: issue.id },
      data: {
        status: "RESOLVED",
        resolutionNotes: params.resolutionNotes.trim(),
        resolvedById: params.supervisorId,
        resolvedAt: new Date(),
      },
    });

    if (issue.taskId && issue.task?.status === "BLOCKED") {
      await tx.productionTask.update({
        where: { id: issue.taskId },
        data: {
          status: params.resumeTaskStatus ?? "IN_PROGRESS",
          version: { increment: 1 },
        },
      });
    }

    // Verifica se ainda existe alguma outra ocorrência bloqueante aberta na ordem
    const otherBlockingCount = await tx.productionIssue.count({
      where: {
        tenantId: params.tenantId,
        productionOrderId: issue.productionOrderId,
        isBlocking: true,
        status: { not: "RESOLVED" },
        id: { not: issue.id },
      },
    });

    if (otherBlockingCount === 0 && issue.productionOrder.status === "BLOCKED") {
      await tx.productionOrder.update({
        where: { id: issue.productionOrderId },
        data: { status: "IN_PROGRESS" },
      });
    }

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: issue.productionOrderId,
        taskId: issue.taskId,
        actorId: params.supervisorId,
        actorName: params.supervisorName,
        action: "ISSUE_RESOLVED",
        fromStatus: "BLOCKED",
        toStatus: otherBlockingCount === 0 ? "IN_PROGRESS" : "BLOCKED",
        metadataJson: JSON.stringify({
          issueId: issue.id,
          resolutionNotes: params.resolutionNotes.trim(),
        }),
      },
    });

    return updatedIssue;
  });

  await dispatchPendingOutboxEvents();
  return resolved;
}

export async function recordQualityInspection(params: {
  tenantId: string;
  taskId: string;
  inspectorId: string;
  inspectorName: string;
  result: QualityResult;
  notes?: string;
}) {
  const db = await getDb();
  const task = await db.productionTask.findFirst({
    where: { id: params.taskId, tenantId: params.tenantId },
    include: { productionOrder: true, stageNode: true },
  });
  if (!task) {
    throw new DomainError("Tarefa não encontrada.", 404, "TASK_NOT_FOUND");
  }

  const outcome = await db.$transaction(async (tx) => {
    let reworkTask = null;

    if (params.result === "REJECTED") {
      reworkTask = await tx.productionTask.create({
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          stageNodeId: task.stageNodeId,
          sectorId: task.sectorId,
          title: `Retrabalho: ${task.title}`,
          status: "READY",
          priority: "HIGH",
          assignedToId: task.assignedToId,
          plannedQuantity: task.plannedQuantity,
          completedQuantity: 0,
          isRework: true,
          dueDate: task.dueDate,
        },
      });
    }

    const inspection = await tx.qualityInspection.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: task.productionOrderId,
        taskId: task.id,
        inspectorId: params.inspectorId,
        result: params.result,
        notes: params.notes?.trim() || null,
        reworkTaskId: reworkTask?.id ?? null,
      },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: task.productionOrderId,
        taskId: task.id,
        actorId: params.inspectorId,
        actorName: params.inspectorName,
        action: `QUALITY_${params.result}`,
        fromStatus: task.status,
        toStatus: task.status,
        metadataJson: JSON.stringify({
          inspectionId: inspection.id,
          reworkTaskId: reworkTask?.id ?? null,
          notes: params.notes ?? null,
        }),
      },
    });

    if (params.result === "REJECTED" && reworkTask) {
      const key = `quality-rejected:${inspection.id}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "production/quality.rejected",
        idempotencyKey: key,
        data: {
          tenantId: params.tenantId,
          productionOrderId: task.productionOrderId,
          orderCode: task.productionOrder.code,
          inspectionId: inspection.id,
          taskId: task.id,
          reworkTaskId: reworkTask.id,
          notes: params.notes ?? null,
          idempotencyKey: key,
        },
      });
    }

    return { inspection, reworkTask };
  });

  await dispatchPendingOutboxEvents();
  return outcome;
}

export async function updatePromisedDeliveryDate(params: {
  tenantId: string;
  productionOrderId: string;
  actorId: string;
  actorName: string;
  newPromisedDate: Date;
  reason: string;
}) {
  const db = await getDb();
  const order = await db.productionOrder.findFirst({
    where: { id: params.productionOrderId, tenantId: params.tenantId },
    include: { commercialOrder: true, currentPublicStage: true },
  });
  if (!order) {
    throw new DomainError("Ordem não encontrada.", 404, "ORDER_NOT_FOUND");
  }

  const updated = await db.$transaction(async (tx) => {
    const nextOrder = await tx.productionOrder.update({
      where: { id: order.id },
      data: {
        promisedDeliveryDate: params.newPromisedDate,
        estimatedCompletionDate: params.newPromisedDate,
      },
    });

    await tx.commercialOrder.update({
      where: { id: order.commercialOrderId },
      data: { promisedDeliveryDate: params.newPromisedDate },
    });

    // Regra obrigatória: nunca ocultar alterações relevantes em prazos prometidos
    const formattedDate = params.newPromisedDate.toLocaleDateString("pt-BR");
    const msg = `Previsão de entrega atualizada para ${formattedDate}. Motivo: ${params.reason.trim()}`;

    await tx.publicTimelineEntry.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        publicStageId: order.currentPublicStageId,
        title: "Atualização de prazo prometido",
        message: msg,
        eventType: "DELAY_NOTICE",
      },
    });

    const key = `promised-date:${order.id}:${params.newPromisedDate.toISOString()}`;
    await enqueueOutboxEvent(tx, {
      tenantId: params.tenantId,
      eventName: "customer/status.updated",
      idempotencyKey: key,
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        orderCode: order.code,
        customerId: order.commercialOrder.customerId,
        publicStageName: order.currentPublicStage?.name || "Prazo atualizado",
        message: msg,
        reason: "PROMISED_DATE_CHANGED",
        idempotencyKey: key,
      },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: "PROMISED_DATE_UPDATED",
        metadataJson: JSON.stringify({
          previousDate: order.promisedDeliveryDate.toISOString(),
          newDate: params.newPromisedDate.toISOString(),
          reason: params.reason.trim(),
        }),
      },
    });

    return nextOrder;
  });

  await dispatchPendingOutboxEvents();
  return updated;
}

export async function scheduleDelivery(params: {
  tenantId: string;
  productionOrderId: string;
  actorId: string;
  actorName: string;
  scheduledDate: Date;
  windowLabel: string;
  address: string;
  installerTeam?: string;
}) {
  const db = await getDb();
  const order = await db.productionOrder.findFirst({
    where: { id: params.productionOrderId, tenantId: params.tenantId },
    include: {
      commercialOrder: true,
      workflowTemplate: {
        include: { publicStages: { orderBy: { orderIndex: "asc" } } },
      },
    },
  });
  if (!order) {
    throw new DomainError("Ordem não encontrada.", 404, "ORDER_NOT_FOUND");
  }

  const deliveryPublicStage =
    order.workflowTemplate.publicStages.find(
      (s) =>
        s.slug.includes("instalacao") ||
        s.slug.includes("entrega") ||
        s.name.toLowerCase().includes("agendada")
    ) ?? null;

  const delivery = await db.$transaction(async (tx) => {
    const record = await tx.deliverySchedule.upsert({
      where: { productionOrderId: order.id },
      update: {
        scheduledDate: params.scheduledDate,
        windowLabel: params.windowLabel.trim(),
        address: params.address.trim(),
        installerTeam: params.installerTeam?.trim() || null,
        status: "SCHEDULED",
      },
      create: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        scheduledDate: params.scheduledDate,
        windowLabel: params.windowLabel.trim(),
        address: params.address.trim(),
        installerTeam: params.installerTeam?.trim() || null,
        status: "SCHEDULED",
      },
    });

    await tx.productionOrder.update({
      where: { id: order.id },
      data: {
        status: "DELIVERY_SCHEDULED",
        ...(deliveryPublicStage
          ? { currentPublicStageId: deliveryPublicStage.id }
          : {}),
      },
    });

    await tx.publicTimelineEntry.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        publicStageId: deliveryPublicStage?.id ?? order.currentPublicStageId,
        title: deliveryPublicStage?.name || "Entrega / Instalação agendada",
        message: `Agendamento proposto para ${params.scheduledDate.toLocaleDateString("pt-BR")} (${params.windowLabel}). Aguardando sua confirmação.`,
        eventType: "DELIVERY_UPDATE",
      },
    });

    const key = `delivery-scheduled:${record.id}:${params.scheduledDate.toISOString()}`;
    await enqueueOutboxEvent(tx, {
      tenantId: params.tenantId,
      eventName: "delivery/scheduled",
      idempotencyKey: key,
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        orderCode: order.code,
        customerId: order.commercialOrder.customerId,
        deliveryId: record.id,
        scheduledDate: params.scheduledDate.toISOString(),
        windowLabel: params.windowLabel.trim(),
        idempotencyKey: key,
      },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: "DELIVERY_SCHEDULED",
        fromStatus: order.status,
        toStatus: "DELIVERY_SCHEDULED",
        metadataJson: JSON.stringify({
          scheduledDate: params.scheduledDate.toISOString(),
          windowLabel: params.windowLabel,
        }),
      },
    });

    return record;
  });

  await dispatchPendingOutboxEvents();
  return delivery;
}

export async function completeDeliveryAndOrder(params: {
  tenantId: string;
  productionOrderId: string;
  actorId: string;
  actorName: string;
}) {
  const db = await getDb();
  const order = await db.productionOrder.findFirst({
    where: { id: params.productionOrderId, tenantId: params.tenantId },
    include: {
      commercialOrder: true,
      delivery: true,
      workflowTemplate: {
        include: { publicStages: { orderBy: { orderIndex: "asc" } } },
      },
    },
  });
  if (!order) {
    throw new DomainError("Ordem não encontrada.", 404, "ORDER_NOT_FOUND");
  }

  const finalPublicStage =
    order.workflowTemplate.publicStages[
      order.workflowTemplate.publicStages.length - 1
    ] ?? null;

  const updated = await db.$transaction(async (tx) => {
    const delivery = order.delivery
      ? await tx.deliverySchedule.update({
          where: { id: order.delivery.id },
          data: { status: "COMPLETED" },
        })
      : null;

    const completedOrder = await tx.productionOrder.update({
      where: { id: order.id },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        ...(finalPublicStage ? { currentPublicStageId: finalPublicStage.id } : {}),
      },
    });

    await tx.commercialOrder.update({
      where: { id: order.commercialOrderId },
      data: { status: "DELIVERED" },
    });

    await tx.publicTimelineEntry.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        publicStageId: finalPublicStage?.id ?? order.currentPublicStageId,
        title: finalPublicStage?.name || "Finalizado",
        message:
          "Entrega e ordem concluídas! Confirme o recebimento e compartilhe sua avaliação no portal.",
        eventType: "DELIVERY_UPDATE",
      },
    });

    if (delivery) {
      const delivKey = `delivery-completed:${delivery.id}`;
      await enqueueOutboxEvent(tx, {
        tenantId: params.tenantId,
        eventName: "delivery/completed",
        idempotencyKey: delivKey,
        data: {
          tenantId: params.tenantId,
          productionOrderId: order.id,
          orderCode: order.code,
          customerId: order.commercialOrder.customerId,
          deliveryId: delivery.id,
          idempotencyKey: delivKey,
        },
      });
    }

    const compKey = `order-completed:${order.id}`;
    await enqueueOutboxEvent(tx, {
      tenantId: params.tenantId,
      eventName: "production/order.completed",
      idempotencyKey: compKey,
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        orderCode: order.code,
        customerId: order.commercialOrder.customerId,
        idempotencyKey: compKey,
      },
    });

    await tx.taskMovementLog.create({
      data: {
        tenantId: params.tenantId,
        productionOrderId: order.id,
        actorId: params.actorId,
        actorName: params.actorName,
        action: "ORDER_COMPLETED",
        fromStatus: order.status,
        toStatus: "COMPLETED",
      },
    });

    return { order: completedOrder, delivery };
  });

  await dispatchPendingOutboxEvents();
  return updated;
}

export async function verifyPortalToken(rawToken: string) {
  const db = await getDb();
  const hash = sha256(rawToken.trim());

  const tokenRecord = await db.customerPortalToken.findUnique({
    where: { tokenHash: hash },
    include: {
      tenant: true,
      productionOrder: {
        include: {
          commercialOrder: {
            include: { customer: true },
          },
          workflowTemplate: {
            include: {
              publicStages: { orderBy: { orderIndex: "asc" } },
            },
          },
          currentPublicStage: true,
          publicTimeline: { orderBy: { createdAt: "desc" } },
          attachments: {
            where: { isCustomerVisible: true },
            orderBy: { createdAt: "desc" },
          },
          approvals: { orderBy: { createdAt: "desc" } },
          delivery: true,
          survey: true,
          supportMessages: { orderBy: { createdAt: "asc" } },
        },
      },
    },
  });

  if (!tokenRecord) {
    throw new DomainError("Link de acompanhamento inválido.", 404, "TOKEN_INVALID");
  }
  if (tokenRecord.revokedAt) {
    throw new DomainError("Este link de acompanhamento foi revogado.", 403, "TOKEN_REVOKED");
  }
  if (tokenRecord.expiresAt < new Date()) {
    throw new DomainError("Este link de acompanhamento expirou.", 403, "TOKEN_EXPIRED");
  }
  if (!tokenRecord.tenant.active) {
    throw new DomainError("Portal temporariamente indisponível.", 403, "TENANT_INACTIVE");
  }

  await db.customerPortalToken.update({
    where: { id: tokenRecord.id },
    data: { lastAccessedAt: new Date() },
  });

  return tokenRecord;
}

export function assertCustomerVerificationCode(
  expectedCode: string,
  providedCode: string | undefined
) {
  if (!providedCode || providedCode.trim() !== expectedCode.trim()) {
    throw new DomainError(
      "Código de verificação inválido. Informe os 4 dígitos cadastrados (documento ou telefone) para confirmar esta ação.",
      403,
      "VERIFICATION_REQUIRED"
    );
  }
}

export async function performCustomerPortalAction(params: {
  rawToken: string;
  verificationCode: string;
  action:
    | {
        type: "APPROVE_PROJECT";
        approvalId: string;
        approved: boolean;
        notes?: string;
      }
    | {
        type: "CONFIRM_DELIVERY";
        confirmed: boolean;
        notes?: string;
      }
    | {
        type: "CONFIRM_RECEIPT";
        receivedByName: string;
      }
    | {
        type: "SUBMIT_SURVEY";
        rating: number;
        comment?: string;
      };
}) {
  const tokenRecord = await verifyPortalToken(params.rawToken);
  const order = tokenRecord.productionOrder;
  const customer = order.commercialOrder.customer;

  assertCustomerVerificationCode(
    customer.verificationCode,
    params.verificationCode
  );

  const db = await getDb();

  if (params.action.type === "APPROVE_PROJECT") {
    const { approvalId, approved, notes } = params.action;
    const approval = await db.customerProjectApproval.findFirst({
      where: {
        id: approvalId,
        tenantId: tokenRecord.tenantId,
        productionOrderId: order.id,
      },
    });
    if (!approval) {
      throw new DomainError("Aprovação não encontrada.", 404, "APPROVAL_NOT_FOUND");
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.customerProjectApproval.update({
        where: { id: approval.id },
        data: {
          status: approved ? "APPROVED" : "CHANGES_REQUESTED",
          customerNotes: notes?.trim() || null,
          respondedAt: new Date(),
          verifiedByMethod: "VERIFICATION_CODE",
        },
      });

      await tx.publicTimelineEntry.create({
        data: {
          tenantId: tokenRecord.tenantId,
          productionOrderId: order.id,
          publicStageId: order.currentPublicStageId,
          title: approved ? "Projeto aprovado" : "Alteração de projeto solicitada",
          message: approved
            ? `Cliente aprovou "${approval.title}".`
            : `Cliente solicitou revisão em "${approval.title}": ${notes || "sem observação"}.`,
          eventType: "PROJECT_APPROVAL",
        },
      });

      const key = `customer-project:${approval.id}:${approved ? "approved" : "changes"}`;
      await enqueueOutboxEvent(tx, {
        tenantId: tokenRecord.tenantId,
        eventName: "customer/project.approved",
        idempotencyKey: key,
        data: {
          tenantId: tokenRecord.tenantId,
          productionOrderId: order.id,
          orderCode: order.code,
          approvalId: approval.id,
          approved,
          customerNotes: notes ?? null,
          idempotencyKey: key,
        },
      });

      return next;
    });

    await dispatchPendingOutboxEvents();
    return updated;
  }

  if (params.action.type === "CONFIRM_DELIVERY") {
    const { confirmed, notes } = params.action;
    if (!order.delivery) {
      throw new DomainError(
        "Não existe entrega agendada para este pedido.",
        404,
        "DELIVERY_NOT_FOUND"
      );
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.deliverySchedule.update({
        where: { id: order.delivery!.id },
        data: {
          status: confirmed ? "CUSTOMER_CONFIRMED" : "RESCHEDULE_REQUESTED",
          customerConfirmedAt: confirmed ? new Date() : null,
          customerNotes: notes?.trim() || null,
        },
      });

      await tx.publicTimelineEntry.create({
        data: {
          tenantId: tokenRecord.tenantId,
          productionOrderId: order.id,
          publicStageId: order.currentPublicStageId,
          title: confirmed
            ? "Agendamento confirmado pelo cliente"
            : "Reagendamento solicitado",
          message: confirmed
            ? `Entrega confirmada para ${order.delivery!.scheduledDate.toLocaleDateString("pt-BR")} (${order.delivery!.windowLabel}).`
            : `Cliente solicitou nova data: ${notes || "aguardando contato"}.`,
          eventType: "DELIVERY_UPDATE",
        },
      });

      return next;
    });

    return updated;
  }

  if (params.action.type === "CONFIRM_RECEIPT") {
    const { receivedByName } = params.action;
    if (!order.delivery) {
      throw new DomainError(
        "Entrega não encontrada para confirmar recebimento.",
        404,
        "DELIVERY_NOT_FOUND"
      );
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.deliverySchedule.update({
        where: { id: order.delivery!.id },
        data: {
          receivedConfirmedAt: new Date(),
          receivedByName: receivedByName.trim(),
        },
      });

      await tx.publicTimelineEntry.create({
        data: {
          tenantId: tokenRecord.tenantId,
          productionOrderId: order.id,
          publicStageId: order.currentPublicStageId,
          title: "Recebimento confirmado",
          message: `Recebimento confirmado por ${receivedByName.trim()}.`,
          eventType: "RECEIPT_CONFIRMED",
        },
      });

      return next;
    });

    return updated;
  }

  // SUBMIT_SURVEY
  const { rating, comment } = params.action;
  if (order.status !== "COMPLETED") {
    throw new DomainError(
      "A pesquisa de satisfação é liberada após a conclusão da ordem.",
      409,
      "ORDER_NOT_COMPLETED"
    );
  }
  if (rating < 1 || rating > 5) {
    throw new DomainError("A nota deve estar entre 1 e 5.", 400, "INVALID_RATING");
  }

  return db.customerSatisfactionSurvey.upsert({
    where: { productionOrderId: order.id },
    update: {
      rating,
      comment: comment?.trim() || null,
      submittedAt: new Date(),
    },
    create: {
      tenantId: tokenRecord.tenantId,
      productionOrderId: order.id,
      rating,
      comment: comment?.trim() || null,
    },
  });
}
