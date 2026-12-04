import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { getSupervisorMetrics } from "@/lib/metrics";

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const db = await getDb();

    const [
      metrics,
      pendingCommercialOrders,
      operators,
      movements,
      notifications,
      workflows,
    ] = await Promise.all([
      getSupervisorMetrics(session.tenantId),
      db.commercialOrder.findMany({
        where: {
          tenantId: session.tenantId,
          status: "CONFIRMED",
          productionOrder: null,
        },
        include: { customer: { select: { id: true, name: true } } },
        orderBy: { promisedDeliveryDate: "asc" },
      }),
      db.user.findMany({
        where: {
          tenantId: session.tenantId,
          active: true,
          role: { in: ["OPERATOR", "SUPERVISOR"] },
        },
        select: { id: true, name: true, email: true, role: true, sectorId: true },
        orderBy: { name: "asc" },
      }),
      db.taskMovementLog.findMany({
        where: { tenantId: session.tenantId },
        include: {
          productionOrder: { select: { code: true } },
          task: { select: { title: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      db.notification.findMany({
        where: {
          tenantId: session.tenantId,
          channel: "INTERNAL",
          OR: [
            { recipientUserId: session.userId },
            { recipientRole: session.role },
            { recipientRole: "SUPERVISOR" },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      db.workflowTemplate.findMany({
        where: { tenantId: session.tenantId, status: "PUBLISHED" },
        select: { id: true, name: true, version: true, isDefault: true },
      }),
    ]);

    return jsonOk({
      ...metrics,
      pendingCommercialOrders,
      operators,
      movements,
      notifications,
      workflows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
