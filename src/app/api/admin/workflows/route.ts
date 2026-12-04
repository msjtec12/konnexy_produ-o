import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const saveWorkflowSchema = z.object({
  workflowId: z.string().min(1),
  name: z.string().min(2).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  publicStages: z.array(
    z.object({
      id: z.string().optional(),
      slug: z.string().min(2),
      name: z.string().min(2),
      description: z.string().optional().nullable(),
      orderIndex: z.number().int().min(0),
      color: z.string().default("#0284c7"),
      notifyCustomerByDefault: z.boolean().default(true),
    })
  ),
  nodes: z.array(
    z.object({
      id: z.string().optional(),
      key: z.string().min(2),
      name: z.string().min(2),
      sectorId: z.string().nullable().optional(),
      publicStageSlug: z.string().nullable().optional(),
      positionX: z.number(),
      positionY: z.number(),
      estimatedHours: z.number().min(0.5).default(4),
      defaultChecklist: z.array(z.string()).default([]),
      notifyCustomerOnEnter: z.boolean().default(false),
      exposeBlockersToCustomer: z.boolean().default(false),
      exposeDelaysToCustomer: z.boolean().default(true),
      exposeReworkToCustomer: z.boolean().default(false),
      isQualityGate: z.boolean().default(false),
      requiresConfirmation: z.boolean().default(false),
    })
  ),
  edges: z.array(
    z.object({
      sourceKey: z.string().min(2),
      targetKey: z.string().min(2),
      label: z.string().optional().nullable(),
    })
  ),
});

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "SUPERVISOR",
    ]);
    const db = await getDb();
    const workflows = await db.workflowTemplate.findMany({
      where: { tenantId: session.tenantId },
      include: {
        publicStages: { orderBy: { orderIndex: "asc" } },
        nodes: { include: { sector: true, publicStage: true } },
        edges: true,
      },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({ workflows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
    ]);
    const body = saveWorkflowSchema.parse(await request.json());
    const db = await getDb();

    const existing = await db.workflowTemplate.findFirst({
      where: { id: body.workflowId, tenantId: session.tenantId },
    });
    if (!existing) {
      return jsonOk({ error: "Fluxo não encontrado." }, 404);
    }

    const updated = await db.$transaction(async (tx) => {
      await tx.workflowTemplate.update({
        where: { id: existing.id },
        data: {
          name: body.name ?? existing.name,
          status: body.status ?? existing.status,
          version: { increment: 1 },
        },
      });

      // Upsert public stages by slug
      const pubStageBySlug = new Map<string, string>();
      for (const ps of body.publicStages) {
        const saved = await tx.publicStage.upsert({
          where: {
            workflowTemplateId_slug: {
              workflowTemplateId: existing.id,
              slug: ps.slug,
            },
          },
          update: {
            name: ps.name,
            description: ps.description ?? null,
            orderIndex: ps.orderIndex,
            color: ps.color,
            notifyCustomerByDefault: ps.notifyCustomerByDefault,
          },
          create: {
            tenantId: session.tenantId,
            workflowTemplateId: existing.id,
            slug: ps.slug,
            name: ps.name,
            description: ps.description ?? null,
            orderIndex: ps.orderIndex,
            color: ps.color,
            notifyCustomerByDefault: ps.notifyCustomerByDefault,
          },
        });
        pubStageBySlug.set(ps.slug, saved.id);
      }

      // Upsert internal stage nodes by key
      const nodeIdByKey = new Map<string, string>();
      for (const node of body.nodes) {
        const publicStageId = node.publicStageSlug
          ? pubStageBySlug.get(node.publicStageSlug) ?? null
          : null;

        const saved = await tx.workflowStageNode.upsert({
          where: {
            workflowTemplateId_key: {
              workflowTemplateId: existing.id,
              key: node.key,
            },
          },
          update: {
            name: node.name,
            sectorId: node.sectorId ?? null,
            publicStageId,
            positionX: node.positionX,
            positionY: node.positionY,
            estimatedHours: node.estimatedHours,
            defaultChecklistJson: JSON.stringify(node.defaultChecklist),
            notifyCustomerOnEnter: node.notifyCustomerOnEnter,
            exposeBlockersToCustomer: node.exposeBlockersToCustomer,
            exposeDelaysToCustomer: node.exposeDelaysToCustomer,
            exposeReworkToCustomer: node.exposeReworkToCustomer,
            isQualityGate: node.isQualityGate,
            requiresConfirmation: node.requiresConfirmation,
          },
          create: {
            tenantId: session.tenantId,
            workflowTemplateId: existing.id,
            key: node.key,
            name: node.name,
            sectorId: node.sectorId ?? null,
            publicStageId,
            positionX: node.positionX,
            positionY: node.positionY,
            estimatedHours: node.estimatedHours,
            defaultChecklistJson: JSON.stringify(node.defaultChecklist),
            notifyCustomerOnEnter: node.notifyCustomerOnEnter,
            exposeBlockersToCustomer: node.exposeBlockersToCustomer,
            exposeDelaysToCustomer: node.exposeDelaysToCustomer,
            exposeReworkToCustomer: node.exposeReworkToCustomer,
            isQualityGate: node.isQualityGate,
            requiresConfirmation: node.requiresConfirmation,
          },
        });
        nodeIdByKey.set(node.key, saved.id);
      }

      // Rebuild edges safely
      await tx.workflowStageEdge.deleteMany({
        where: {
          tenantId: session.tenantId,
          workflowTemplateId: existing.id,
        },
      });

      for (const edge of body.edges) {
        const srcId = nodeIdByKey.get(edge.sourceKey);
        const dstId = nodeIdByKey.get(edge.targetKey);
        if (srcId && dstId && srcId !== dstId) {
          await tx.workflowStageEdge.create({
            data: {
              tenantId: session.tenantId,
              workflowTemplateId: existing.id,
              sourceNodeId: srcId,
              targetNodeId: dstId,
              label: edge.label ?? null,
            },
          });
        }
      }

      return tx.workflowTemplate.findUnique({
        where: { id: existing.id },
        include: {
          publicStages: { orderBy: { orderIndex: "asc" } },
          nodes: true,
          edges: true,
        },
      });
    });

    return jsonOk({ workflow: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
