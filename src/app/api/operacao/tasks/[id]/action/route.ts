import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { transitionTask } from "@/lib/workflow-engine";

const actionSchema = z.object({
  action: z.enum(["START", "PAUSE", "RESUME", "PARTIAL", "COMPLETE"]),
  expectedVersion: z.number().int().optional(),
  completedQuantity: z.number().int().min(0).optional(),
  pauseReason: z.string().optional(),
  confirmed: z.boolean().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const { id } = await context.params;
    const body = actionSchema.parse(await request.json());

    const result = await transitionTask({
      tenantId: session.tenantId,
      taskId: id,
      actorId: session.userId,
      actorName: session.name,
      action: body.action,
      expectedVersion: body.expectedVersion,
      completedQuantity: body.completedQuantity,
      pauseReason: body.pauseReason,
      confirmed: body.confirmed,
    });

    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
