import { getDb } from "./db";

export async function getSupervisorMetrics(tenantId: string) {
  const db = await getDb();
  const now = new Date();

  const [orders, tasks, sectors, openIssues, pendingApprovals, surveys, deliveries] =
    await Promise.all([
      db.productionOrder.findMany({
        where: { tenantId },
        include: {
          commercialOrder: { include: { customer: true } },
          currentPublicStage: true,
          tasks: {
            include: {
              sector: true,
              assignedTo: { select: { id: true, name: true, role: true } },
              stageNode: true,
            },
          },
          issues: { where: { status: { not: "RESOLVED" } } },
          delivery: true,
        },
        orderBy: [{ priority: "desc" }, { promisedDeliveryDate: "asc" }],
      }),
      db.productionTask.findMany({
        where: { tenantId },
        include: { stageNode: true, sector: true },
      }),
      db.sector.findMany({
        where: { tenantId, active: true },
        orderBy: { name: "asc" },
      }),
      db.productionIssue.findMany({
        where: { tenantId, status: { not: "RESOLVED" } },
        include: {
          productionOrder: { select: { id: true, code: true } },
          task: { select: { id: true, title: true } },
          reportedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.customerProjectApproval.findMany({
        where: { tenantId, status: "PENDING" },
        include: {
          productionOrder: { select: { id: true, code: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.customerSatisfactionSurvey.findMany({
        where: { tenantId },
      }),
      db.deliverySchedule.findMany({
        where: { tenantId },
        include: {
          productionOrder: {
            select: {
              id: true,
              code: true,
              status: true,
              commercialOrder: {
                select: {
                  title: true,
                  customer: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: { scheduledDate: "asc" },
      }),
    ]);

  const delayedOrders = orders.filter(
    (o) =>
      o.status !== "COMPLETED" &&
      o.status !== "CANCELLED" &&
      o.promisedDeliveryDate < now
  );

  const blockedOrders = orders.filter((o) => o.status === "BLOCKED");
  const inProgressOrders = orders.filter((o) => o.status === "IN_PROGRESS");
  const completedOrders = orders.filter((o) => o.status === "COMPLETED");
  const reworkTasks = tasks.filter((t) => t.isRework);

  const plannedUnits = tasks
    .filter((t) => !t.isRework)
    .reduce((sum, t) => sum + t.plannedQuantity, 0);
  const completedUnits = tasks
    .filter((t) => !t.isRework)
    .reduce((sum, t) => sum + t.completedQuantity, 0);

  const onTimeCompleted = completedOrders.filter(
    (o) => o.completedAt && o.completedAt <= o.promisedDeliveryDate
  ).length;
  const onTimeRate =
    completedOrders.length > 0
      ? Math.round((onTimeCompleted / completedOrders.length) * 100)
      : null;

  const avgSatisfaction =
    surveys.length > 0
      ? Number(
          (
            surveys.reduce((sum, s) => sum + s.rating, 0) / surveys.length
          ).toFixed(2)
        )
      : null;

  const sectorCapacity = sectors.map((sector) => {
    const sectorActiveTasks = tasks.filter(
      (t) =>
        t.sectorId === sector.id &&
        ["READY", "IN_PROGRESS", "PAUSED", "BLOCKED"].includes(t.status)
    );
    const allocatedHours = sectorActiveTasks.reduce(
      (sum, t) => sum + (t.stageNode?.estimatedHours ?? 2),
      0
    );
    const allocatedUnits = sectorActiveTasks.reduce(
      (sum, t) => sum + Math.max(0, t.plannedQuantity - t.completedQuantity),
      0
    );
    const activeOrderIds = new Set(
      sectorActiveTasks.map((t) => t.productionOrderId)
    );

    return {
      sectorId: sector.id,
      name: sector.name,
      code: sector.code,
      color: sector.color,
      dailyCapacityHours: sector.dailyCapacityHours,
      dailyCapacityUnits: sector.dailyCapacityUnits,
      allocatedHours: Number(allocatedHours.toFixed(1)),
      allocatedUnits,
      activeTasksCount: sectorActiveTasks.length,
      activeOrdersCount: activeOrderIds.size,
      utilizationPercent:
        sector.dailyCapacityHours > 0
          ? Math.round((allocatedHours / sector.dailyCapacityHours) * 100)
          : 0,
    };
  });

  return {
    generatedAt: now.toISOString(),
    kpis: {
      totalOrders: orders.length,
      plannedOrders: orders.filter((o) => o.status === "PLANNED").length,
      inProgressOrders: inProgressOrders.length,
      blockedOrders: blockedOrders.length,
      delayedOrders: delayedOrders.length,
      readyForDeliveryOrders: orders.filter(
        (o) => o.status === "READY_FOR_DELIVERY"
      ).length,
      deliveryScheduledOrders: orders.filter(
        (o) => o.status === "DELIVERY_SCHEDULED"
      ).length,
      completedOrders: completedOrders.length,
      plannedUnits,
      completedUnits,
      openIssuesCount: openIssues.length,
      pendingApprovalsCount: pendingApprovals.length,
      reworkTasksCount: reworkTasks.length,
      onTimeRate,
      avgSatisfaction,
      surveysCount: surveys.length,
    },
    sectorCapacity,
    orders,
    openIssues,
    pendingApprovals,
    deliveries,
  };
}

export async function getTvBoardData(tenantId: string) {
  const db = await getDb();
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, logoUrl: true, primaryColor: true, accentColor: true },
  });
  const metrics = await getSupervisorMetrics(tenantId);

  // Modo TV: sem dados pessoais desnecessários e sem rankings individuais de funcionários
  const priorityOrders = metrics.orders
    .filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED")
    .slice(0, 8)
    .map((o) => ({
      id: o.id,
      code: o.code,
      title: o.commercialOrder.title,
      priority: o.priority,
      status: o.status,
      publicStage: o.currentPublicStage?.name ?? "Em andamento",
      promisedDeliveryDate: o.promisedDeliveryDate.toISOString(),
      isDelayed: o.promisedDeliveryDate < new Date(),
      completedTasks: o.tasks.filter((t) => t.status === "COMPLETED").length,
      totalTasks: o.tasks.length,
    }));

  const operationalAlerts = metrics.openIssues.slice(0, 6).map((issue) => ({
    id: issue.id,
    orderCode: issue.productionOrder.code,
    title: issue.title,
    severity: issue.severity,
    isBlocking: issue.isBlocking,
    createdAt: issue.createdAt.toISOString(),
  }));

  const upcomingDeliveries = metrics.deliveries
    .filter((d) => d.status !== "COMPLETED")
    .slice(0, 6)
    .map((d) => ({
      id: d.id,
      orderCode: d.productionOrder.code,
      orderTitle: d.productionOrder.commercialOrder.title,
      scheduledDate: d.scheduledDate.toISOString(),
      windowLabel: d.windowLabel,
      status: d.status,
    }));

  return {
    tenant,
    generatedAt: metrics.generatedAt,
    summary: {
      plannedOrders: metrics.kpis.plannedOrders,
      inProgressOrders: metrics.kpis.inProgressOrders,
      blockedOrders: metrics.kpis.blockedOrders,
      delayedOrders: metrics.kpis.delayedOrders,
      completedOrders: metrics.kpis.completedOrders,
      plannedUnits: metrics.kpis.plannedUnits,
      completedUnits: metrics.kpis.completedUnits,
      openIssuesCount: metrics.kpis.openIssuesCount,
    },
    ordersBySector: metrics.sectorCapacity.map((s) => ({
      sectorId: s.sectorId,
      name: s.name,
      color: s.color,
      activeOrdersCount: s.activeOrdersCount,
      activeTasksCount: s.activeTasksCount,
      utilizationPercent: s.utilizationPercent,
    })),
    priorityOrders,
    operationalAlerts,
    upcomingDeliveries,
  };
}
