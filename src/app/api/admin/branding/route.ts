import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { generateSecureToken, sha256 } from "@/lib/crypto";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const brandingSchema = z.object({
  name: z.string().min(2).optional(),
  logoUrl: z.string().url().optional().or(z.literal("")),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  rotateTvToken: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), ["ADMIN"]);
    const body = brandingSchema.parse(await request.json());
    const db = await getDb();

    let newTvToken: string | null = null;
    if (body.rotateTvToken) {
      newTvToken = `TV-${generateSecureToken(12)}`;
    }

    const tenant = await db.tenant.update({
      where: { id: session.tenantId },
      data: {
        ...(body.name ? { name: body.name.trim() } : {}),
        ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl || null } : {}),
        ...(body.primaryColor ? { primaryColor: body.primaryColor } : {}),
        ...(body.accentColor ? { accentColor: body.accentColor } : {}),
        ...(newTvToken ? { tvTokenHash: sha256(newTvToken) } : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        logoUrl: true,
        primaryColor: true,
        accentColor: true,
      },
    });

    return jsonOk({ tenant, newTvToken });
  } catch (err) {
    return handleApiError(err);
  }
}
