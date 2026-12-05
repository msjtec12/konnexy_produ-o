import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { getIntegrationHealth } from "@/lib/notifications/adapters";

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), ["ADMIN"]);
    const db = await getDb();
    const where = { tenantId: session.tenantId };
    const [pending, dispatched, failed, events] = await Promise.all([
      db.outboxEvent.count({ where: { ...where, status: "PENDING" } }),
      db.outboxEvent.count({ where: { ...where, status: "DISPATCHED" } }),
      db.outboxEvent.count({ where: { ...where, status: "FAILED" } }),
      db.outboxEvent.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
        select: {
          id: true,
          eventName: true,
          status: true,
          attempts: true,
          createdAt: true,
          dispatchedAt: true,
        },
      }),
    ]);
    return jsonOk({ counts: { pending, dispatched, failed }, events, integrations: getIntegrationHealth() });
  } catch (err) {
    return handleApiError(err);
  }
}
