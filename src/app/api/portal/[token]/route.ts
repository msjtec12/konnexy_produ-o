import { handleApiError, jsonOk } from "@/lib/api-helpers";
import { verifyPortalToken } from "@/lib/workflow-engine";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const record = await verifyPortalToken(token);
    const order = record.productionOrder;
    const publicStages = order.workflowTemplate.publicStages;

    const currentStageIndex = order.currentPublicStageId
      ? publicStages.findIndex((s) => s.id === order.currentPublicStageId)
      : 0;

    const totalPublicStages = publicStages.length;
    const completedPublicStagesCount =
      order.status === "COMPLETED"
        ? totalPublicStages
        : Math.max(0, currentStageIndex + 1);

    // Somente dados públicos autorizados — NUNCA custos internos, ocorrências privadas ou produtividade individual
    return jsonOk({
      branding: {
        companyName: record.tenant.name,
        logoUrl: record.tenant.logoUrl,
        primaryColor: record.tenant.primaryColor,
        accentColor: record.tenant.accentColor,
      },
      order: {
        code: order.code,
        orderNumber: order.commercialOrder.orderNumber,
        title: order.commercialOrder.title,
        description: order.commercialOrder.description,
        customerFirstName: order.commercialOrder.customer.name.split(" ")[0],
        products: JSON.parse(order.commercialOrder.productsJson || "[]"),
        status: order.status,
        promisedDeliveryDate: order.promisedDeliveryDate.toISOString(),
        estimatedCompletionDate: order.estimatedCompletionDate.toISOString(),
        completedAt: order.completedAt?.toISOString() ?? null,
      },
      progress: {
        basis: "COMPLETED_PUBLIC_STAGES",
        completedStages: completedPublicStagesCount,
        totalStages: totalPublicStages,
        currentStageId: order.currentPublicStageId,
        currentStageName: order.currentPublicStage?.name ?? "Pedido confirmado",
        disclaimer:
          "Este indicador representa etapas públicas concluídas do fluxo de atendimento, e não necessariamente o percentual físico de fabricação.",
      },
      publicStages: publicStages.map((stage, idx) => ({
        id: stage.id,
        slug: stage.slug,
        name: stage.name,
        description: stage.description,
        color: stage.color,
        orderIndex: stage.orderIndex,
        state:
          order.status === "COMPLETED" || idx < currentStageIndex
            ? "COMPLETED"
            : idx === currentStageIndex
            ? "CURRENT"
            : "UPCOMING",
      })),
      timeline: order.publicTimeline.map((entry) => ({
        id: entry.id,
        title: entry.title,
        message: entry.message,
        eventType: entry.eventType,
        createdAt: entry.createdAt.toISOString(),
      })),
      authorizedMedia: order.attachments.map((att) => ({
        id: att.id,
        kind: att.kind,
        title: att.title,
        fileUrl: att.fileUrl,
        mimeType: att.mimeType,
        createdAt: att.createdAt.toISOString(),
      })),
      approvals: order.approvals.map((app) => ({
        id: app.id,
        title: app.title,
        documentUrl: app.documentUrl,
        status: app.status,
        customerNotes: app.customerNotes,
        respondedAt: app.respondedAt?.toISOString() ?? null,
      })),
      delivery: order.delivery
        ? {
            id: order.delivery.id,
            scheduledDate: order.delivery.scheduledDate.toISOString(),
            windowLabel: order.delivery.windowLabel,
            address: order.delivery.address,
            status: order.delivery.status,
            customerConfirmedAt:
              order.delivery.customerConfirmedAt?.toISOString() ?? null,
            customerNotes: order.delivery.customerNotes,
            receivedConfirmedAt:
              order.delivery.receivedConfirmedAt?.toISOString() ?? null,
            receivedByName: order.delivery.receivedByName,
          }
        : null,
      survey: order.survey
        ? {
            rating: order.survey.rating,
            comment: order.survey.comment,
            submittedAt: order.survey.submittedAt.toISOString(),
          }
        : null,
      supportMessages: order.supportMessages.map((m) => ({
        id: m.id,
        senderType: m.senderType,
        senderName: m.senderName,
        message: m.message,
        createdAt: m.createdAt.toISOString(),
      })),
      tokenExpiresAt: record.expiresAt.toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
