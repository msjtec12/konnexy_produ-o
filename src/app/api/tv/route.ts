import { getSessionFromCookies } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { getTvBoardData } from "@/lib/metrics";
import { seedDatabaseIfEmpty } from "@/lib/seed-data";
import { isDemoModeEnabled, isProductionRuntime } from "@/lib/env";
import {
  checkRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export async function GET(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit({
      key: `tv:${ip}`,
      maxRequests: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    if (!isProductionRuntime() && isDemoModeEnabled()) {
      await seedDatabaseIfEmpty();
    }

    const { searchParams } = new URL(request.url);
    const tvToken =
      request.headers.get("x-tv-token")?.trim() ||
      searchParams.get("token")?.trim();

    let tenantId: string | null = null;

    if (tvToken) {
      const db = await getDb();
      const tenant = await db.tenant.findUnique({
        where: { tvTokenHash: sha256(tvToken) },
        select: { id: true, active: true },
      });
      if (!tenant || !tenant.active) {
        return jsonOk({ error: "Token de TV inválido ou empresa inativa." }, 401);
      }
      tenantId = tenant.id;
    } else {
      const session = await getSessionFromCookies();
      if (!session?.tenantId) {
        return jsonOk(
          { error: "Autentique-se ou informe um token válido de painel TV." },
          401
        );
      }
      tenantId = session.tenantId;
    }

    const data = await getTvBoardData(tenantId);
    return jsonOk(data);
  } catch (err) {
    return handleApiError(err);
  }
}
