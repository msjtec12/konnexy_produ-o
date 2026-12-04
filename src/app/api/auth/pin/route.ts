import { z } from "zod";
import {
  authenticateOperatorByPin,
  getTerminalFromCookies,
  setSessionCookie,
} from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const pinSchema = z.object({
  pin: z.string().min(4).max(8),
  operatorEmail: z.string().email().optional(),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit({
      key: `pin:${ip}`,
      maxRequests: 8,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const terminal = await getTerminalFromCookies();
    if (!terminal) {
      return jsonOk(
        {
          error:
            "Este dispositivo não é um terminal autorizado. Autorize o terminal antes de entrar com PIN.",
        },
        403
      );
    }

    const body = pinSchema.parse(await request.json());
    const session = await authenticateOperatorByPin(
      terminal,
      body.pin,
      body.operatorEmail
    );

    if (!session) {
      return jsonOk({ error: "PIN inválido para este terminal." }, 401);
    }

    const maxAgeSeconds = Math.max(60, terminal.autoLogoutMinutes * 60);
    await setSessionCookie(session, maxAgeSeconds);
    return jsonOk({
      user: session,
      autoLogoutMinutes: terminal.autoLogoutMinutes,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
