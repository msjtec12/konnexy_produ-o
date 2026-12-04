import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const createCustomerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional(),
  verificationCode: z.string().min(4).max(8),
  consentWhatsapp: z.boolean().default(false),
  consentEmail: z.boolean().default(true),
  consentWebPush: z.boolean().default(false),
});

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
      "SUPERVISOR",
    ]);
    const db = await getDb();
    const customers = await db.customer.findMany({
      where: { tenantId: session.tenantId },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({ customers });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
    ]);
    const body = createCustomerSchema.parse(await request.json());
    const db = await getDb();

    const customer = await db.customer.create({
      data: {
        tenantId: session.tenantId,
        name: body.name.trim(),
        email: body.email?.trim() || null,
        phone: body.phone?.trim() || null,
        verificationCode: body.verificationCode.trim(),
        consentWhatsapp: body.consentWhatsapp,
        consentEmail: body.consentEmail,
        consentWebPush: body.consentWebPush,
      },
    });
    return jsonOk({ customer }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
