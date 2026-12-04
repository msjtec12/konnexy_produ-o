import QRCode from "qrcode";
import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { generateSecureToken, sha256 } from "@/lib/crypto";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import {
  cancelProductionOrder,
  updatePromisedDeliveryDate,
} from "@/lib/workflow-engine";

const patchOrderSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REASSIGN_TASK"),
    taskId: z.string().min(1),
    assignedToId: z.string().nullable(),
    dueDate: z.string().optional(),
  }),
  z.object({
    action: z.literal("UPDATE_PROMISED_DATE"),
    newPromisedDate: z.string().min(8),
    reason: z.string().min(3),
  }),
  z.object({
    action: z.literal("CREATE_APPROVAL"),
    title: z.string().min(3),
    documentUrl: z.string().optional(),
  }),
  z.object({
    action: z.literal("ISSUE_PORTAL_TOKEN"),
    expiresInDays: z.number().int().min(1).max(365).default(90),
    revokePrevious: z.boolean().default(false),
  }),
  z.object({
    action: z.literal("REPLY_CUSTOMER"),
    message: z.string().min(1),
  }),
  z.object({
    action: z.literal("CANCEL_ORDER"),
    reason: z.string().min(3),
  }),
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const { id } = await context.params;
    const db = await getDb();

    const order = await db.productionOrder.findFirst({
      where: { id, tenantId: session.tenantId },
      include: {
        commercialOrder: { include: { customer: true } },
        currentPublicStage: true,
        tasks: {
          include: {
            sector: true,
            assignedTo: { select: { id: true, name: true, email: true } },
            checklistItems: true,
            stageNode: { include: { publicStage: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        issues: { orderBy: { createdAt: "desc" } },
        inspections: { orderBy: { createdAt: "desc" } },
        movements: { orderBy: { createdAt: "desc" }, take: 50 },
        publicTimeline: { orderBy: { createdAt: "desc" } },
        approvals: { orderBy: { createdAt: "desc" } },
        delivery: true,
        survey: true,
        supportMessages: { orderBy: { createdAt: "asc" } },
        attachments: { orderBy: { createdAt: "desc" } },
      },
    });

    if (!order) {
      return jsonOk({ error: "Ordem de produção não encontrada." }, 404);
    }

    const qrCodeDataUrl = await QRCode.toDataURL(order.qrCodePayload, {
      width: 240,
      margin: 1,
    });

    return jsonOk({ order, qrCodeDataUrl });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const { id } = await context.params;
    const body = patchOrderSchema.parse(await request.json());
    const db = await getDb();

    const order = await db.productionOrder.findFirst({
      where: { id, tenantId: session.tenantId },
    });
    if (!order) {
      return jsonOk({ error: "Ordem de produção não encontrada." }, 404);
    }

    if (body.action === "REASSIGN_TASK") {
      const task = await db.productionTask.findFirst({
        where: {
          id: body.taskId,
          productionOrderId: order.id,
          tenantId: session.tenantId,
        },
      });
      if (!task) {
        return jsonOk({ error: "Tarefa não encontrada nesta ordem." }, 404);
      }

      const updated = await db.productionTask.update({
        where: { id: task.id },
        data: {
          assignedToId: body.assignedToId,
          ...(body.dueDate ? { dueDate: new Date(body.dueDate) } : {}),
          version: { increment: 1 },
        },
      });
      await db.taskMovementLog.create({
        data: {
          tenantId: session.tenantId,
          productionOrderId: order.id,
          taskId: task.id,
          actorId: session.userId,
          actorName: session.name,
          action: "TASK_REASSIGNED",
          metadataJson: JSON.stringify({ assignedToId: body.assignedToId }),
        },
      });
      return jsonOk({ task: updated });
    }

    if (body.action === "UPDATE_PROMISED_DATE") {
      const updated = await updatePromisedDeliveryDate({
        tenantId: session.tenantId,
        productionOrderId: order.id,
        actorId: session.userId,
        actorName: session.name,
        newPromisedDate: new Date(body.newPromisedDate),
        reason: body.reason,
      });
      return jsonOk({ order: updated });
    }

    if (body.action === "CREATE_APPROVAL") {
      const approval = await db.customerProjectApproval.create({
        data: {
          tenantId: session.tenantId,
          productionOrderId: order.id,
          title: body.title.trim(),
          documentUrl: body.documentUrl?.trim() || null,
          status: "PENDING",
        },
      });
      return jsonOk({ approval }, 201);
    }

    if (body.action === "ISSUE_PORTAL_TOKEN") {
      if (body.revokePrevious) {
        await db.customerPortalToken.updateMany({
          where: {
            tenantId: session.tenantId,
            productionOrderId: order.id,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
      }
      const rawToken = generateSecureToken(24);
      const token = await db.customerPortalToken.create({
        data: {
          tenantId: session.tenantId,
          productionOrderId: order.id,
          tokenHash: sha256(rawToken),
          expiresAt: new Date(
            Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000
          ),
        },
      });
      return jsonOk({
        tokenId: token.id,
        portalToken: rawToken,
        portalPath: `/acompanhar/${rawToken}`,
        expiresAt: token.expiresAt,
      });
    }

    if (body.action === "CANCEL_ORDER") {
      const cancelled = await cancelProductionOrder({
        tenantId: session.tenantId,
        productionOrderId: order.id,
        actorId: session.userId,
        actorName: session.name,
        reason: body.reason,
      });
      return jsonOk({ order: cancelled });
    }

    // REPLY_CUSTOMER
    const msg = await db.customerSupportMessage.create({
      data: {
        tenantId: session.tenantId,
        productionOrderId: order.id,
        senderType: "COMPANY",
        senderName: session.name,
        message: body.message.trim(),
      },
    });
    return jsonOk({ message: msg }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
