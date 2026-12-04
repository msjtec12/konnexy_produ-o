import { getDb } from "@/lib/db";
import type { KonnexyEventName, KonnexyEvents } from "./events";
import {
  createInternalNotification,
  dispatchCustomerNotification,
} from "@/lib/notifications/service";
import { forwardToActivepieces } from "@/lib/notifications/adapters";

export async function runIdempotentConsumer<T>(params: {
  eventId: string;
  consumerName: string;
  idempotencyKey?: string;
  handler: () => Promise<T>;
}): Promise<{ skipped: boolean; result?: T }> {
  const db = await getDb();

  const existing = await db.eventProcessingLog.findUnique({
    where: {
      eventId_consumerName: {
        eventId: params.eventId,
        consumerName: params.consumerName,
      },
    },
  });

  if (existing && existing.status === "PROCESSED") {
    return { skipped: true };
  }

  try {
    const result = await params.handler();
    await db.eventProcessingLog.upsert({
      where: {
        eventId_consumerName: {
          eventId: params.eventId,
          consumerName: params.consumerName,
        },
      },
      update: {
        status: "PROCESSED",
        errorMessage: null,
        processedAt: new Date(),
      },
      create: {
        eventId: params.eventId,
        consumerName: params.consumerName,
        idempotencyKey: params.idempotencyKey ?? null,
        status: "PROCESSED",
      },
    });
    return { skipped: false, result };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Erro desconhecido no consumidor.";
    await db.eventProcessingLog.upsert({
      where: {
        eventId_consumerName: {
          eventId: params.eventId,
          consumerName: params.consumerName,
        },
      },
      update: {
        status: "FAILED",
        errorMessage,
        processedAt: new Date(),
      },
      create: {
        eventId: params.eventId,
        consumerName: params.consumerName,
        idempotencyKey: params.idempotencyKey ?? null,
        status: "FAILED",
        errorMessage,
      },
    });
    throw err;
  }
}

export async function handleDomainEvent<E extends KonnexyEventName>(params: {
  eventId: string;
  eventName: E;
  data: KonnexyEvents[E]["data"];
}): Promise<{ skipped: boolean }> {
  const { eventId, eventName, data } = params;

  const outcome = await runIdempotentConsumer({
    eventId,
    consumerName: `domain:${eventName}`,
    idempotencyKey: data.idempotencyKey,
    handler: async () => {
      switch (eventName) {
        case "production/order.created": {
          const d = data as KonnexyEvents["production/order.created"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `Nova ordem criada: ${d.orderCode}`,
            body: "Ordem de produção iniciada conforme fluxo publicado e pronta para acompanhamento.",
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "production/task.assigned": {
          const d = data as KonnexyEvents["production/task.assigned"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientUserId: d.assigneeId,
            recipientRole: d.assigneeId ? null : "OPERATOR",
            title: `Nova tarefa atribuída: ${d.taskTitle}`,
            body: "Uma tarefa foi liberada e atribuída para execução no modo operacional.",
            linkUrl: `/operacao?task=${d.taskId}`,
          });
          break;
        }

        case "production/task.started": {
          const d = data as KonnexyEvents["production/task.started"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `Tarefa iniciada: ${d.taskTitle}`,
            body: `${d.actorName} iniciou a execução da etapa.`,
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "production/task.paused": {
          const d = data as KonnexyEvents["production/task.paused"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `Tarefa pausada: ${d.taskTitle}`,
            body: d.reason
              ? `Pausa registrada: ${d.reason}`
              : "Operador pausou temporariamente a tarefa.",
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "production/task.completed": {
          const d = data as KonnexyEvents["production/task.completed"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `Etapa concluída: ${d.taskTitle}`,
            body:
              d.unlockedTaskIds.length > 0
                ? `${d.unlockedTaskIds.length} próxima(s) etapa(s) liberada(s) automaticamente.`
                : "Todas as etapas desta trilha foram finalizadas.",
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "production/order.blocked": {
          const d = data as KonnexyEvents["production/order.blocked"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `BLOQUEIO em ${d.orderCode}: ${d.title}`,
            body: `Severidade ${d.severity}. Intervenção do supervisor necessária para desbloqueio.`,
            linkUrl: `/supervisor?order=${d.productionOrderId}&tab=issues`,
          });
          break;
        }

        case "production/quality.rejected": {
          const d = data as KonnexyEvents["production/quality.rejected"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: `Qualidade reprovada em ${d.orderCode}`,
            body: d.notes
              ? `Retrabalho gerado automaticamente: ${d.notes}`
              : "Retrabalho gerado automaticamente após reprovação de qualidade.",
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "production/order.completed": {
          const d = data as KonnexyEvents["production/order.completed"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "ADMIN",
            title: `Ordem concluída: ${d.orderCode}`,
            body: "Produção e entrega encerradas com sucesso.",
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          await dispatchCustomerNotification({
            tenantId: d.tenantId,
            customerId: d.customerId,
            title: `Pedido ${d.orderCode} concluído!`,
            body: "Seu pedido foi finalizado. Avalie sua experiência no portal de acompanhamento.",
            idempotencyKey: d.idempotencyKey,
          });
          break;
        }

        case "customer/project.approved": {
          const d = data as KonnexyEvents["customer/project.approved"]["data"];
          await createInternalNotification({
            tenantId: d.tenantId,
            recipientRole: "SUPERVISOR",
            title: d.approved
              ? `Projeto aprovado pelo cliente (${d.orderCode})`
              : `Alteração solicitada pelo cliente (${d.orderCode})`,
            body:
              d.customerNotes ||
              (d.approved
                ? "Cliente confirmou o projeto no portal."
                : "Cliente solicitou revisão no projeto."),
            linkUrl: `/supervisor?order=${d.productionOrderId}`,
          });
          break;
        }

        case "customer/status.updated": {
          const d = data as KonnexyEvents["customer/status.updated"]["data"];
          await dispatchCustomerNotification({
            tenantId: d.tenantId,
            customerId: d.customerId,
            title: `Atualização do pedido ${d.orderCode}: ${d.publicStageName}`,
            body: d.message,
            idempotencyKey: d.idempotencyKey,
          });
          break;
        }

        case "delivery/scheduled": {
          const d = data as KonnexyEvents["delivery/scheduled"]["data"];
          await dispatchCustomerNotification({
            tenantId: d.tenantId,
            customerId: d.customerId,
            title: `Entrega agendada para ${d.orderCode}`,
            body: `Prevista para ${new Date(d.scheduledDate).toLocaleDateString("pt-BR")} (${d.windowLabel}). Acesse o portal para confirmar o agendamento.`,
            idempotencyKey: d.idempotencyKey,
          });
          break;
        }

        case "delivery/completed": {
          const d = data as KonnexyEvents["delivery/completed"]["data"];
          await dispatchCustomerNotification({
            tenantId: d.tenantId,
            customerId: d.customerId,
            title: `Entrega concluída (${d.orderCode})`,
            body: "Confirme o recebimento e responda à pesquisa de satisfação no seu portal de acompanhamento.",
            idempotencyKey: d.idempotencyKey,
          });
          break;
        }
      }

      // Camada opcional Activepieces (nunca fonte de verdade)
      if (process.env.ACTIVEPIECES_WEBHOOK_URL) {
        const db = await getDb();
        const apResult = await forwardToActivepieces({
          eventName,
          payload: data as Record<string, unknown>,
          idempotencyKey: data.idempotencyKey,
        });
        await db.notification.create({
          data: {
            tenantId: data.tenantId,
            channel: "ACTIVEPIECES",
            title: `Activepieces: ${eventName}`,
            body: `Encaminhamento opcional do evento ${eventName}`,
            status: apResult.status,
            providerDetails: apResult.details,
          },
        });
      }
    },
  });

  return { skipped: outcome.skipped };
}

export async function scanUpcomingDeadlines(tenantId?: string) {
  const db = await getDb();
  const now = new Date();
  const in48Hours = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const orders = await db.productionOrder.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      status: { notIn: ["COMPLETED", "CANCELLED"] },
      promisedDeliveryDate: { lte: in48Hours },
    },
  });

  let alertsCreated = 0;
  for (const order of orders) {
    const isLate = order.promisedDeliveryDate < now;
    const dayBucket = now.toISOString().slice(0, 10);
    const outcome = await runIdempotentConsumer({
      eventId: `deadline:${order.id}:${dayBucket}:${isLate ? "late" : "soon"}`,
      consumerName: "cron:deadline-monitor",
      handler: async () => {
        await createInternalNotification({
          tenantId: order.tenantId,
          recipientRole: "SUPERVISOR",
          title: isLate
            ? `PRAZO VENCIDO: ${order.code}`
            : `Prazo próximo do vencimento: ${order.code}`,
          body: isLate
            ? `Ordem ${order.code} ultrapassou a data prometida (${order.promisedDeliveryDate.toLocaleDateString("pt-BR")}).`
            : `Ordem ${order.code} vence em menos de 48h (${order.promisedDeliveryDate.toLocaleDateString("pt-BR")}).`,
          linkUrl: `/supervisor?order=${order.id}`,
        });
      },
    });
    if (!outcome.skipped) alertsCreated++;
  }

  return { scannedOrders: orders.length, alertsCreated };
}
