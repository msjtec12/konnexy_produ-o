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

    // Validate the graph on the server as well as in the visual editor.
    const keys = new Set(body.nodes.map((node) => node.key));
    const slugs = new Set(body.publicStages.map((stage) => stage.slug));
    if (!keys.size || keys.size !== body.nodes.length || slugs.size !== body.publicStages.length) {
      return jsonOk({ error: "Fluxo vazio ou identificadores duplicados." }, 400);
    }
    const graph = new Map<string, string[]>(Array.from(keys, (key) => [key, []]));
    const indegree = new Map<string, number>(Array.from(keys, (key) => [key, 0]));
    const connected = new Set<string>();
    for (const edge of body.edges) {
      const targets = graph.get(edge.sourceKey);
      if (!targets || !keys.has(edge.targetKey) || edge.sourceKey === edge.targetKey || targets.includes(edge.targetKey)) {
        return jsonOk({ error: "Dependência inválida ou duplicada." }, 400);
      }
      targets.push(edge.targetKey);
      connected.add(edge.sourceKey);
      connected.add(edge.targetKey);
      indegree.set(edge.targetKey, indegree.get(edge.targetKey)! + 1);
    }
    if (keys.size > 1 && connected.size !== keys.size) {
      return jsonOk({ error: "Existem etapas desconectadas." }, 400);
    }
    const ready = Array.from(keys).filter((key) => indegree.get(key) === 0);
    let visited = 0;
    while (ready.length) {
      const key = ready.pop()!;
      visited++;
      for (const target of graph.get(key)!) {
        const degree = indegree.get(target)! - 1;
        indegree.set(target, degree);
        if (degree === 0) ready.push(target);
      }
    }
    if (visited !== keys.size) {
      return jsonOk({ error: "O fluxo contém dependências circulares." }, 400);
    }
    if (body.nodes.some((node) => node.publicStageSlug && !slugs.has(node.publicStageSlug))) {
      return jsonOk({ error: "Etapa pública inexistente." }, 400);
    }
    const sectorIds = [...new Set(body.nodes.flatMap((node) => node.sectorId ? [node.sectorId] : []))];
    if (sectorIds.length) {
      const count = await db.sector.count({ where: { tenantId: session.tenantId, id: { in: sectorIds } } });
      if (count !== sectorIds.length) return jsonOk({ error: "Setor inválido para esta empresa." }, 400);
    }

    const existing = await db.workflowTemplate.findFirst({
      where: { id: body.workflowId, tenantId: session.tenantId },
      include: { _count: { select: { productionOrders: true } } },
    });
    if (!existing) {
      return jsonOk({ error: "Fluxo não encontrado." }, 404);
    }

    const updated = await db.$transaction(async (tx) => {
      // Imutabilidade de ordens ativas: se já existem OPs vinculadas a este template,
      // cria automaticamente uma NOVA versão do fluxo e preserva intacta a versão anterior.
      let targetWorkflowId = existing.id;

      if (existing._count.productionOrders > 0) {
        await tx.workflowTemplate.update({
          where: { id: existing.id },
          data: { isDefault: false },
        });
        const cloned = await tx.workflowTemplate.create({
          data: {
            tenantId: session.tenantId,
            name: body.name ?? existing.name,
            version: existing.version + 1,
            status: body.status ?? "PUBLISHED",
            isDefault: true,
          },
        });
        targetWorkflowId = cloned.id;
      } else {
        await tx.workflowTemplate.update({
          where: { id: existing.id },
          data: {
            name: body.name ?? existing.name,
            status: body.status ?? existing.status,
            version: { increment: 1 },
          },
        });
      }

      // Upsert public stages by slug
      const pubStageBySlug = new Map<string, string>();
      for (const ps of body.publicStages) {
        const saved = await tx.publicStage.upsert({
          where: {
            workflowTemplateId_slug: {
              workflowTemplateId: targetWorkflowId,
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
            workflowTemplateId: targetWorkflowId,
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
              workflowTemplateId: targetWorkflowId,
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
            workflowTemplateId: targetWorkflowId,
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
          workflowTemplateId: targetWorkflowId,
        },
      });

      for (const edge of body.edges) {
        const srcId = nodeIdByKey.get(edge.sourceKey);
        const dstId = nodeIdByKey.get(edge.targetKey);
        if (srcId && dstId && srcId !== dstId) {
          await tx.workflowStageEdge.create({
            data: {
              tenantId: session.tenantId,
              workflowTemplateId: targetWorkflowId,
              sourceNodeId: srcId,
              targetNodeId: dstId,
              label: edge.label ?? null,
            },
          });
        }
      }

      return tx.workflowTemplate.findUnique({
        where: { id: targetWorkflowId },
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
