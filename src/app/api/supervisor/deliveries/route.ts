import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import {
  completeDeliveryAndOrder,
  scheduleDelivery,
} from "@/lib/workflow-engine";

const scheduleSchema = z.object({
  productionOrderId: z.string().min(1),
  scheduledDate: z.string().min(8),
  windowLabel: z.string().min(3),
  address: z.string().min(4),
  installerTeam: z.string().optional(),
});

const completeSchema = z.object({
  productionOrderId: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = scheduleSchema.parse(await request.json());

    const delivery = await scheduleDelivery({
      tenantId: session.tenantId,
      productionOrderId: body.productionOrderId,
      actorId: session.userId,
      actorName: session.name,
      scheduledDate: new Date(body.scheduledDate),
      windowLabel: body.windowLabel,
      address: body.address,
      installerTeam: body.installerTeam,
    });

    return jsonOk({ delivery }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = completeSchema.parse(await request.json());

    const result = await completeDeliveryAndOrder({
      tenantId: session.tenantId,
      productionOrderId: body.productionOrderId,
      actorId: session.userId,
      actorName: session.name,
    });

    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
