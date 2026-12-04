import { assertTenantSession, getSessionFromCookies } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleApiError, jsonOk } from "@/lib/api-helpers";

export async function GET(request: Request) {
  try {
    const session = assertTenantSession(await getSessionFromCookies(), [
      "OPERATOR",
      "SUPERVISOR",
      "ADMIN",
    ]);
    const db = await getDb();
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") || "mine"; // mine | sector | all
    const priority = searchParams.get("priority");
    const qr = searchParams.get("qr")?.trim();
    const dueFilter = searchParams.get("due"); // today | late | all

    const where: Record<string, unknown> = {
      tenantId: session.tenantId,
      status: { not: "LOCKED" },
    };

    if (scope === "mine") {
      where.assignedToId = session.userId;
    } else if (scope === "sector" && session.sectorId) {
      where.sectorId = session.sectorId;
    }

    if (priority && ["LOW", "NORMAL", "HIGH", "URGENT"].includes(priority)) {
      where.priority = priority;
    }

    if (qr) {
      where.productionOrder = {
        OR: [
          { qrCodePayload: { contains: qr } },
          { code: { contains: qr.toUpperCase() } },
        ],
      };
    }

    const now = new Date();
    if (dueFilter === "late") {
      where.dueDate = { lt: now };
      where.status = { notIn: ["LOCKED", "COMPLETED"] };
    } else if (dueFilter === "today") {
      const endOfDay = new Date(now);
      endOfDay.setHours(23, 59, 59, 999);
      where.dueDate = { lte: endOfDay };
      where.status = { notIn: ["LOCKED", "COMPLETED"] };
    }

    const tasks = await db.productionTask.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        plannedQuantity: true,
        completedQuantity: true,
        isPartial: true,
        isRework: true,
        dueDate: true,
        startedAt: true,
        pausedAt: true,
        completedAt: true,
        totalActiveSeconds: true,
        version: true,
        assignedToId: true,
        sector: { select: { id: true, name: true, code: true, color: true } },
        stageNode: {
          select: {
            id: true,
            name: true,
            requiresConfirmation: true,
            isQualityGate: true,
          },
        },
        checklistItems: {
          select: {
            id: true,
            label: true,
            required: true,
            completed: true,
          },
          orderBy: { createdAt: "asc" },
        },
        // NUNCA retornar valores financeiros ou custos internos no modo operacional
        productionOrder: {
          select: {
            id: true,
            code: true,
            qrCodePayload: true,
            status: true,
            priority: true,
            promisedDeliveryDate: true,
            commercialOrder: {
              select: {
                orderNumber: true,
                title: true,
                description: true,
                productsJson: true,
              },
            },
            attachments: {
              select: {
                id: true,
                kind: true,
                title: true,
                fileUrl: true,
                mimeType: true,
                createdAt: true,
              },
              orderBy: { createdAt: "desc" },
            },
          },
        },
      },
      orderBy: [{ status: "asc" }, { priority: "desc" }, { dueDate: "asc" }],
    });

    return jsonOk({
      tasks,
      operator: {
        id: session.userId,
        name: session.name,
        role: session.role,
        sectorId: session.sectorId,
        autoLogoutAt: session.autoLogoutAt ?? null,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
