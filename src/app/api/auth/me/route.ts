import { getSessionFromCookies, getTerminalFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

export async function GET() {
  try {
    const [session, terminal] = await Promise.all([
      getSessionFromCookies(),
      getTerminalFromCookies(),
    ]);

    let unreadNotifications = 0;
    let tenant = null;

    if (session?.tenantId) {
      const db = await getDb();
      [unreadNotifications, tenant] = await Promise.all([
        db.notification.count({
          where: {
            tenantId: session.tenantId,
            channel: "INTERNAL",
            status: "UNREAD",
            OR: [
              { recipientUserId: session.userId },
              { recipientRole: session.role },
            ],
          },
        }),
        db.tenant.findUnique({
          where: { id: session.tenantId },
          select: {
            id: true,
            name: true,
            slug: true,
            logoUrl: true,
            primaryColor: true,
            accentColor: true,
          },
        }),
      ]);
    }

    return jsonOk({
      user: session,
      terminal,
      tenant,
      unreadNotifications,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
