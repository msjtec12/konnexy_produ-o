import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { toggleChecklistItem } from "@/lib/workflow-engine";

const checklistSchema = z.object({
  checklistItemId: z.string().min(1),
  completed: z.boolean(),
});

export async function PATCH(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = checklistSchema.parse(await request.json());

    const item = await toggleChecklistItem({
      tenantId: session.tenantId,
      checklistItemId: body.checklistItemId,
      actorId: session.userId,
      completed: body.completed,
    });

    return jsonOk({ item });
  } catch (err) {
    return handleApiError(err);
  }
}
