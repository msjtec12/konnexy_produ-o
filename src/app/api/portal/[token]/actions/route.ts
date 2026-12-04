import { z } from "zod";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { performCustomerPortalAction } from "@/lib/workflow-engine";
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const portalActionSchema = z.object({
  verificationCode: z.string().min(4),
  action: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("APPROVE_PROJECT"),
      approvalId: z.string().min(1),
      approved: z.boolean(),
      notes: z.string().optional(),
    }),
    z.object({
      type: z.literal("CONFIRM_DELIVERY"),
      confirmed: z.boolean(),
      notes: z.string().optional(),
    }),
    z.object({
      type: z.literal("CONFIRM_RECEIPT"),
      receivedByName: z.string().min(2),
    }),
    z.object({
      type: z.literal("SUBMIT_SURVEY"),
      rating: z.number().int().min(1).max(5),
      comment: z.string().optional(),
    }),
  ]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const ip = getClientIp(request);
    const { token } = await context.params;
    const rl = checkRateLimit({
      key: `portal-action:${ip}:${token.slice(0, 12)}`,
      maxRequests: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const body = portalActionSchema.parse(await request.json());

    const result = await performCustomerPortalAction({
      rawToken: token,
      verificationCode: body.verificationCode,
      action: body.action,
    });

    return jsonOk({ ok: true, result });
  } catch (err) {
    return handleApiError(err);
  }
}
