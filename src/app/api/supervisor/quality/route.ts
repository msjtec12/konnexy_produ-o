import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { recordQualityInspection } from "@/lib/workflow-engine";

const qualitySchema = z.object({
  taskId: z.string().min(1),
  result: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = qualitySchema.parse(await request.json());

    const outcome = await recordQualityInspection({
      tenantId: session.tenantId,
      taskId: body.taskId,
      inspectorId: session.userId,
      inspectorName: session.name,
      result: body.result,
      notes: body.notes,
    });

    return jsonOk(outcome, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
