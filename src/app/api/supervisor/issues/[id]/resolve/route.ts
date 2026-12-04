import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { resolveProductionIssue } from "@/lib/workflow-engine";

const resolveSchema = z.object({
  resolutionNotes: z.string().min(3),
  resumeTaskStatus: z.enum(["IN_PROGRESS", "READY", "PAUSED"]).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const { id } = await context.params;
    const body = resolveSchema.parse(await request.json());

    const issue = await resolveProductionIssue({
      tenantId: session.tenantId,
      issueId: id,
      supervisorId: session.userId,
      supervisorName: session.name,
      resolutionNotes: body.resolutionNotes,
      resumeTaskStatus: body.resumeTaskStatus,
    });

    return jsonOk({ issue });
  } catch (err) {
    return handleApiError(err);
  }
}
