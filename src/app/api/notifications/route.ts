import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const markReadSchema = z.object({
  notificationId: z.string().min(1),
});

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
      "SUPERVISOR",
      "OPERATOR",
    ]);
    const db = await getDb();

    const notifications = await db.notification.findMany({
      where: {
        tenantId: session.tenantId,
        channel: "INTERNAL",
        OR: [
          { recipientUserId: session.userId },
          { recipientRole: session.role },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    return jsonOk({ notifications });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
      "SUPERVISOR",
      "OPERATOR",
    ]);
    const body = markReadSchema.parse(await request.json());
    const db = await getDb();

    const updated = await db.notification.updateMany({
      where: {
        id: body.notificationId,
        tenantId: session.tenantId,
      },
      data: {
        status: "READ",
        readAt: new Date(),
      },
    });

    return jsonOk({ updated: updated.count });
  } catch (err) {
    return handleApiError(err);
  }
}
