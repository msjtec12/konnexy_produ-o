import QRCode from "qrcode";
import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { createProductionOrderFromCommercial } from "@/lib/workflow-engine";

const createProdOrderSchema = z.object({
  commercialOrderId: z.string().min(1),
  workflowTemplateId: z.string().optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  estimatedCompletionDate: z.string().optional(),
  portalTokenExpiresInDays: z.number().int().min(1).max(365).default(90),
  assigneeOverrides: z.record(z.string(), z.string()).optional(),
});

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = createProdOrderSchema.parse(await request.json());

    const result = await createProductionOrderFromCommercial({
      tenantId: session.tenantId,
      actorId: session.userId,
      actorName: session.name,
      commercialOrderId: body.commercialOrderId,
      workflowTemplateId: body.workflowTemplateId,
      priority: body.priority,
      estimatedCompletionDate: body.estimatedCompletionDate
        ? new Date(body.estimatedCompletionDate)
        : undefined,
      portalTokenExpiresInDays: body.portalTokenExpiresInDays,
      assigneeOverrides: body.assigneeOverrides,
    });

    const qrCodeDataUrl = await QRCode.toDataURL(result.order.qrCodePayload, {
      width: 240,
      margin: 1,
    });

    return jsonOk(
      {
        ...result,
        qrCodeDataUrl,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
