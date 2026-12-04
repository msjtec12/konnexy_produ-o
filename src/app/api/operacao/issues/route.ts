import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { reportProductionIssue } from "@/lib/workflow-engine";

const issueSchema = z.object({
  productionOrderId: z.string().min(1),
  taskId: z.string().nullable().optional(),
  type: z
    .enum([
      "BLOCKER",
      "SUPPORT_REQUEST",
      "MATERIAL_SHORTAGE",
      "QUALITY_DEFECT",
      "MACHINE_FAILURE",
      "OTHER",
    ])
    .default("BLOCKER"),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("HIGH"),
  title: z.string().min(3),
  description: z.string().min(3),
  isBlocking: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = issueSchema.parse(await request.json());

    const issue = await reportProductionIssue({
      tenantId: session.tenantId,
      productionOrderId: body.productionOrderId,
      taskId: body.taskId ?? null,
      actorId: session.userId,
      actorName: session.name,
      type: body.type,
      severity: body.severity,
      title: body.title,
      description: body.description,
      isBlocking: body.isBlocking,
    });

    return jsonOk({ issue }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
