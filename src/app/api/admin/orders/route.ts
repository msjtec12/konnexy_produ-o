import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { createCommercialOrder } from "@/lib/workflow-engine";

const createOrderSchema = z.object({
  customerId: z.string().min(1),
  orderNumber: z.string().min(2),
  title: z.string().min(3),
  description: z.string().optional(),
  products: z
    .array(
      z.object({
        name: z.string().min(1),
        sku: z.string().optional(),
        quantity: z.number().int().min(1),
        unit: z.string().default("un"),
        specs: z.string().optional(),
      })
    )
    .min(1),
  internalCostCents: z.number().int().min(0).optional(),
  totalValueCents: z.number().int().min(0).optional(),
  promisedDeliveryDate: z.string().min(8),
});

export async function GET() {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "ADMIN",
      "COMMERCIAL",
      "SUPERVISOR",
    ]);
    const db = await getDb();
    const orders = await db.commercialOrder.findMany({
      where: { tenantId: session.tenantId },
      include: { customer: true, productionOrder: true },
      orderBy: { createdAt: "desc" },
    });
    return jsonOk({ orders });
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
    const body = createOrderSchema.parse(await request.json());

    const order = await createCommercialOrder({
      tenantId: session.tenantId,
      actorId: session.userId,
      customerId: body.customerId,
      orderNumber: body.orderNumber,
      title: body.title,
      description: body.description,
      products: body.products,
      internalCostCents: body.internalCostCents,
      totalValueCents: body.totalValueCents,
      promisedDeliveryDate: new Date(body.promisedDeliveryDate),
    });

    return jsonOk({ order }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
