import { z } from "zod";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { verifyPortalToken } from "@/lib/workflow-engine";

const messageSchema = z.object({
  message: z.string().min(2).max(1500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const body = messageSchema.parse(await request.json());
    const record = await verifyPortalToken(token);
    const db = await getDb();

    const msg = await db.customerSupportMessage.create({
      data: {
        tenantId: record.tenantId,
        productionOrderId: record.productionOrderId,
        senderType: "CUSTOMER",
        senderName: record.productionOrder.commercialOrder.customer.name,
        message: body.message.trim(),
      },
    });

    return jsonOk({ message: msg }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
