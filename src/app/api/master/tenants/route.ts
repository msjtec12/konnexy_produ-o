import { z } from "zod";
import { assertRole, getSessionFromCookies } from "@/lib/auth";
import { generateSecureToken, hashSecret, sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const createTenantSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2).regex(/^[a-z0-9-]+$/),
  plan: z.enum(["STARTER", "PRO", "ENTERPRISE"]).default("PRO"),
  primaryColor: z.string().default("#0f172a"),
  accentColor: z.string().default("#0284c7"),
  adminName: z.string().min(2),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(6),
});

const patchTenantSchema = z.object({
  tenantId: z.string().min(1),
  active: z.boolean().optional(),
  plan: z.enum(["STARTER", "PRO", "ENTERPRISE"]).optional(),
});

export async function GET() {
  try {
    assertRole(await getSessionFromCookies(), ["MASTER_ADMIN"]);
    const db = await getDb();

    const [tenants, totalOutboxPending, totalOutboxFailed] = await Promise.all([
      db.tenant.findMany({
        include: {
          _count: {
            select: {
              users: true,
              productionOrders: true,
              commercialOrders: true,
              terminals: true,
              issues: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.outboxEvent.count({ where: { status: "PENDING" } }),
      db.outboxEvent.count({ where: { status: "FAILED" } }),
    ]);

    return jsonOk({
      tenants: tenants.map((t) => ({ ...t, tvTokenHash: undefined })),
      platformHealth: {
        totalTenants: tenants.length,
        activeTenants: tenants.filter((t) => t.active).length,
        totalOutboxPending,
        totalOutboxFailed,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    assertRole(await getSessionFromCookies(), ["MASTER_ADMIN"]);
    const body = createTenantSchema.parse(await request.json());
    const db = await getDb();

    const tvToken = `TV-${generateSecureToken(10)}`;
    const passHash = await hashSecret(body.adminPassword);

    const created = await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: body.name.trim(),
          slug: body.slug.trim().toLowerCase(),
          plan: body.plan,
          primaryColor: body.primaryColor,
          accentColor: body.accentColor,
          tvTokenHash: sha256(tvToken),
        },
      });

      const admin = await tx.user.create({
        data: {
          tenantId: tenant.id,
          name: body.adminName.trim(),
          email: body.adminEmail.trim().toLowerCase(),
          passwordHash: passHash,
          role: "ADMIN",
        },
      });

      return { tenant, admin };
    });

    return jsonOk(
      {
        tenant: { ...created.tenant, tvTokenHash: undefined },
        adminEmail: created.admin.email,
        tvToken,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    assertRole(await getSessionFromCookies(), ["MASTER_ADMIN"]);
    const body = patchTenantSchema.parse(await request.json());
    const db = await getDb();

    const tenant = await db.tenant.update({
      where: { id: body.tenantId },
      data: {
        ...(body.active !== undefined ? { active: body.active } : {}),
        ...(body.plan ? { plan: body.plan } : {}),
      },
      select: { id: true, name: true, slug: true, plan: true, active: true },
    });

    return jsonOk({ tenant });
  } catch (err) {
    return handleApiError(err);
  }
}
