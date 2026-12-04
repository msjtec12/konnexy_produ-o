import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import {
  processOfflineSyncBatch,
  syncBatchSchema,
} from "@/lib/sync-service";

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const body = syncBatchSchema.parse(await request.json());

    const results = await processOfflineSyncBatch({
      tenantId: session.tenantId,
      actorId: session.userId,
      actorName: session.name,
      mutations: body.mutations,
    });

    return jsonOk({ results });
  } catch (err) {
    return handleApiError(err);
  }
}
