import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const uploadSchema = z.object({
  title: z.string().min(2),
  fileUrl: z.string().min(10),
  mimeType: z.string().default("image/jpeg"),
  kind: z
    .enum(["PROJECT_DOC", "PHOTO_EVIDENCE", "CUSTOMER_DOC"])
    .default("PHOTO_EVIDENCE"),
  isCustomerVisible: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const { id } = await context.params;
    const body = uploadSchema.parse(await request.json());
    const db = await getDb();

    const task = await db.productionTask.findFirst({
      where: { id, tenantId: session.tenantId },
      select: { id: true, productionOrderId: true },
    });
    if (!task) {
      return jsonOk({ error: "Tarefa não encontrada." }, 404);
    }

    // Limite defensivo de payload para evidências base64
    if (body.fileUrl.length > 2_500_000) {
      return jsonOk(
        { error: "Arquivo excede o limite de 2MB para upload direto." },
        413
      );
    }

    const attachment = await db.taskAttachment.create({
      data: {
        tenantId: session.tenantId,
        productionOrderId: task.productionOrderId,
        taskId: task.id,
        kind: body.kind,
        title: body.title.trim(),
        fileUrl: body.fileUrl,
        mimeType: body.mimeType,
        // Operador comum não publica foto ao cliente automaticamente sem autorização
        isCustomerVisible:
          session.role === "OPERATOR" ? false : body.isCustomerVisible,
        uploadedById: session.userId,
      },
    });

    return jsonOk({ attachment }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
