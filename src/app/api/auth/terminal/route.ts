import { z } from "zod";
import { authorizeTerminalByCode, setTerminalCookie } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { seedDatabaseIfEmpty } from "@/lib/seed-data";
import { isDemoModeEnabled, isProductionRuntime } from "@/lib/env";
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const terminalSchema = z.object({
  code: z.string().min(3),
  token: z.string().min(4),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit({
      key: `terminal:${ip}`,
      maxRequests: 8,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    if (!isProductionRuntime() && isDemoModeEnabled()) {
      await seedDatabaseIfEmpty();
    }

    const body = terminalSchema.parse(await request.json());
    const terminal = await authorizeTerminalByCode(body.code, body.token);
    if (!terminal) {
      return jsonOk(
        { error: "Terminal não encontrado, inativo ou token inválido." },
        401
      );
    }
    await setTerminalCookie(terminal);
    return jsonOk({ terminal });
  } catch (err) {
    return handleApiError(err);
  }
}
