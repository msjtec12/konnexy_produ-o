import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { generateSecureToken, sha256 } from "@/lib/crypto";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const createTerminalSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(3).max(32),
  sectorId: z.string().nullable().optional(),
  autoLogoutMinutes: z.number().int().min(1).max(120).default(15),
});

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), ["ADMIN"]);
    const body = createTerminalSchema.parse(await request.json());
    const db = await getDb();

    const rawToken = `TERM-${generateSecureToken(14)}`;
    const terminal = await db.authorizedTerminal.create({
      data: {
        tenantId: session.tenantId,
        name: body.name.trim(),
        code: body.code.trim().toUpperCase(),
        sectorId: body.sectorId || null,
        autoLogoutMinutes: body.autoLogoutMinutes,
        tokenHash: sha256(rawToken),
      },
    });

    return jsonOk(
      {
        terminal: { ...terminal, tokenHash: undefined },
        rawToken,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
