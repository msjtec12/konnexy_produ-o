import type { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/lib/db";
import { inngest } from "@/inngest/client";
import type { KonnexyEventName, KonnexyEvents } from "@/inngest/events";
import { handleDomainEvent } from "@/inngest/handlers";

type DbOrTx = Prisma.TransactionClient;

export async function enqueueOutboxEvent<E extends KonnexyEventName>(
  tx: DbOrTx,
  params: {
    tenantId: string;
    eventName: E;
    idempotencyKey: string;
    data: KonnexyEvents[E]["data"];
  }
) {
  return tx.outboxEvent.upsert({
    where: { idempotencyKey: params.idempotencyKey },
    update: {},
    create: {
      tenantId: params.tenantId,
      eventName: params.eventName,
      idempotencyKey: params.idempotencyKey,
      payloadJson: JSON.stringify(params.data),
      status: "PENDING",
    },
  });
}

export async function dispatchPendingOutboxEvents(limit = 25): Promise<{
  processed: number;
  failed: number;
  mode: "inngest" | "local-durable-fallback";
}> {
  const db = await getDb();
  const pending = await db.outboxEvent.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const useInngestCloud = Boolean(process.env.INNGEST_EVENT_KEY);
  let processed = 0;
  let failed = 0;

  for (const row of pending) {
    try {
      const eventName = row.eventName as KonnexyEventName;
      const data = JSON.parse(row.payloadJson);

      if (useInngestCloud) {
        await inngest.send({
          id: row.idempotencyKey,
          name: eventName,
          data,
        });
      } else {
        // Quando Inngest Cloud não está configurado localmente/testes,
        // executa o mesmo consumidor idempotente diretamente sem perder durabilidade do outbox.
        await handleDomainEvent({
          eventId: row.idempotencyKey,
          eventName,
          data,
        });
      }

      await db.outboxEvent.update({
        where: { id: row.id },
        data: {
          status: "DISPATCHED",
          attempts: { increment: 1 },
          dispatchedAt: new Date(),
          lastError: null,
        },
      });
      processed++;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Erro ao despachar evento outbox.";
      await db.outboxEvent.update({
        where: { id: row.id },
        data: {
          status: row.attempts >= 4 ? "FAILED" : "PENDING",
          attempts: { increment: 1 },
          lastError: message.slice(0, 500),
        },
      });
      failed++;
    }
  }

  return {
    processed,
    failed,
    mode: useInngestCloud ? "inngest" : "local-durable-fallback",
  };
}
