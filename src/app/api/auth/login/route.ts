import { z } from "zod";
import {
  authenticateWithEmailPassword,
  setSessionCookie,
} from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { seedDatabaseIfEmpty } from "@/lib/seed-data";
import { isDemoModeEnabled, isProductionRuntime } from "@/lib/env";
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit({
      key: `login:${ip}`,
      maxRequests: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    if (!isProductionRuntime() && isDemoModeEnabled()) {
      await seedDatabaseIfEmpty();
    }

    const body = loginSchema.parse(await request.json());
    const session = await authenticateWithEmailPassword(
      body.email,
      body.password
    );
    if (!session) {
      return jsonOk({ error: "Credenciais inválidas ou usuário inativo." }, 401);
    }
    await setSessionCookie(session);
    return jsonOk({ user: session });
  } catch (err) {
    return handleApiError(err);
  }
}
