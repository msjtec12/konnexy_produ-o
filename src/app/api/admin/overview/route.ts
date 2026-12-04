import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { getIntegrationHealth } from "@/lib/notifications/adapters";

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
      "SUPERVISOR",
    ]);
    const db = await getDb();

    const [
      tenant,
      customers,
      sectors,
      users,
      terminals,
      commercialOrders,
      workflows,
      notifications,
    ] = await Promise.all([
      db.tenant.findUnique({
        where: { id: session.tenantId },
        select: {
          id: true,
          name: true,
          slug: true,
          plan: true,
          logoUrl: true,
          primaryColor: true,
          accentColor: true,
        },
      }),
      db.customer.findMany({
        where: { tenantId: session.tenantId },
        orderBy: { createdAt: "desc" },
      }),
      db.sector.findMany({
        where: { tenantId: session.tenantId },
        orderBy: { name: "asc" },
      }),
      db.user.findMany({
        where: { tenantId: session.tenantId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          sectorId: true,
          active: true,
          pinHash: true,
          createdAt: true,
        },
        orderBy: { name: "asc" },
      }),
      db.authorizedTerminal.findMany({
        where: { tenantId: session.tenantId },
        include: { sector: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      db.commercialOrder.findMany({
        where: { tenantId: session.tenantId },
        include: {
          customer: true,
          productionOrder: {
            select: {
              id: true,
              code: true,
              status: true,
              currentPublicStage: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.workflowTemplate.findMany({
        where: { tenantId: session.tenantId },
        include: {
          publicStages: { orderBy: { orderIndex: "asc" } },
          nodes: { orderBy: { positionX: "asc" } },
          edges: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      db.notification.findMany({
        where: { tenantId: session.tenantId },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);

    return jsonOk({
      tenant,
      customers,
      sectors,
      users: users.map((u) => ({
        ...u,
        hasPin: Boolean(u.pinHash),
        pinHash: undefined,
      })),
      terminals: terminals.map((t) => ({
        ...t,
        tokenHash: undefined,
      })),
      commercialOrders,
      workflows,
      notifications,
      integrations: getIntegrationHealth(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
