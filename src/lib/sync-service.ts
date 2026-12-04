import { z } from "zod";
import { getDb } from "@/lib/db";
import {
  DomainError,
  reportProductionIssue,
  toggleChecklistItem,
  transitionTask,
} from "@/lib/workflow-engine";

export const syncMutationSchema = z.object({
  clientMutationId: z.string().min(6),
  kind: z.enum(["TASK_ACTION", "CHECKLIST_TOGGLE", "REPORT_ISSUE"]),
  payload: z.record(z.string(), z.unknown()),
});

export const syncBatchSchema = z.object({
  mutations: z.array(syncMutationSchema).min(1).max(50),
});

export async function processOfflineSyncBatch(params: {
  tenantId: string;
  actorId: string;
  actorName: string;
  mutations: Array<z.infer<typeof syncMutationSchema>>;
}) {
  const db = await getDb();
  const results = [];

  for (const mutation of params.mutations) {
    // Idempotência: se clientMutationId já foi processado, retorna resultado salvo sem duplicar
    const existing = await db.syncMutationLog.findUnique({
      where: { clientMutationId: mutation.clientMutationId },
    });

    if (existing) {
      results.push({
        clientMutationId: mutation.clientMutationId,
        status: existing.status,
        deduplicated: true,
        result: JSON.parse(existing.responseJson),
      });
      continue;
    }

    try {
      let data: unknown;

      if (mutation.kind === "TASK_ACTION") {
        const p = z
          .object({
            taskId: z.string().min(1),
            action: z.enum(["START", "PAUSE", "RESUME", "PARTIAL", "COMPLETE"]),
            expectedVersion: z.number().int().optional(),
            completedQuantity: z.number().int().min(0).optional(),
            pauseReason: z.string().optional(),
            confirmed: z.boolean().optional(),
          })
          .parse(mutation.payload);

        data = await transitionTask({
          tenantId: params.tenantId,
          taskId: p.taskId,
          actorId: params.actorId,
          actorName: params.actorName,
          action: p.action,
          expectedVersion: p.expectedVersion,
          completedQuantity: p.completedQuantity,
          pauseReason: p.pauseReason,
          confirmed: p.confirmed,
        });
      } else if (mutation.kind === "CHECKLIST_TOGGLE") {
        const p = z
          .object({
            checklistItemId: z.string().min(1),
            completed: z.boolean(),
          })
          .parse(mutation.payload);

        data = await toggleChecklistItem({
          tenantId: params.tenantId,
          checklistItemId: p.checklistItemId,
          actorId: params.actorId,
          completed: p.completed,
        });
      } else {
        const p = z
          .object({
            productionOrderId: z.string().min(1),
            taskId: z.string().nullable().optional(),
            type: z
              .enum([
                "BLOCKER",
                "SUPPORT_REQUEST",
                "MATERIAL_SHORTAGE",
                "QUALITY_DEFECT",
                "MACHINE_FAILURE",
                "OTHER",
              ])
              .default("BLOCKER"),
            severity: z
              .enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"])
              .default("HIGH"),
            title: z.string().min(3),
            description: z.string().min(3),
            isBlocking: z.boolean().default(true),
          })
          .parse(mutation.payload);

        data = await reportProductionIssue({
          tenantId: params.tenantId,
          productionOrderId: p.productionOrderId,
          taskId: p.taskId ?? null,
          actorId: params.actorId,
          actorName: params.actorName,
          type: p.type,
          severity: p.severity,
          title: p.title,
          description: p.description,
          isBlocking: p.isBlocking,
        });
      }

      await db.syncMutationLog.create({
        data: {
          tenantId: params.tenantId,
          clientMutationId: mutation.clientMutationId,
          actorId: params.actorId,
          endpoint: mutation.kind,
          status: "APPLIED",
          responseJson: JSON.stringify(data),
        },
      });

      results.push({
        clientMutationId: mutation.clientMutationId,
        status: "APPLIED",
        deduplicated: false,
        result: data,
      });
    } catch (err) {
      const isConflict =
        err instanceof DomainError &&
        (err.status === 409 || err.code === "VERSION_CONFLICT");

      const status = isConflict ? "CONFLICT" : "REJECTED";
      const errorBody =
        err instanceof DomainError
          ? { error: err.message, code: err.code, details: err.details ?? null }
          : { error: err instanceof Error ? err.message : "Erro na sincronização." };

      await db.syncMutationLog.create({
        data: {
          tenantId: params.tenantId,
          clientMutationId: mutation.clientMutationId,
          actorId: params.actorId,
          endpoint: mutation.kind,
          status,
          responseJson: JSON.stringify(errorBody),
        },
      });

      results.push({
        clientMutationId: mutation.clientMutationId,
        status,
        deduplicated: false,
        result: errorBody,
      });
    }
  }

  return results;
}
