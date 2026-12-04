import { z } from "zod";
import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
]);

const uploadSchema = z.object({
  title: z.string().min(2).max(160),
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

    if (!ALLOWED_MIME_TYPES.has(body.mimeType.toLowerCase())) {
      return jsonOk(
        {
          error:
            "Tipo de arquivo não permitido. Aceitos: JPEG, PNG, WebP, PDF ou TXT.",
        },
        415
      );
    }

    const isSafeUrl =
      body.fileUrl.startsWith("https://") ||
      body.fileUrl.startsWith(`data:${body.mimeType.toLowerCase()};base64,`);
    if (!isSafeUrl) {
      return jsonOk(
        { error: "Formato de URL/anexo inválido ou incompatível com o MIME informado." },
        400
      );
    }

    const db = await getDb();
    const task = await db.productionTask.findFirst({
      where: { id, tenantId: session.tenantId },
      select: { id: true, productionOrderId: true },
    });
    if (!task) {
      return jsonOk({ error: "Tarefa não encontrada." }, 404);
    }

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
        mimeType: body.mimeType.toLowerCase(),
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
