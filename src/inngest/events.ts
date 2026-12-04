export type KonnexyEvents = {
  "production/order.created": {
    data: {
      tenantId: string;
      productionOrderId: string;
      commercialOrderId: string;
      orderCode: string;
      customerId: string;
      idempotencyKey: string;
    };
  };
  "production/task.assigned": {
    data: {
      tenantId: string;
      productionOrderId: string;
      taskId: string;
      taskTitle: string;
      assigneeId: string | null;
      sectorId: string | null;
      idempotencyKey: string;
    };
  };
  "production/task.started": {
    data: {
      tenantId: string;
      productionOrderId: string;
      taskId: string;
      taskTitle: string;
      actorId: string;
      actorName: string;
      idempotencyKey: string;
    };
  };
  "production/task.paused": {
    data: {
      tenantId: string;
      productionOrderId: string;
      taskId: string;
      taskTitle: string;
      actorId: string;
      reason?: string;
      idempotencyKey: string;
    };
  };
  "production/task.completed": {
    data: {
      tenantId: string;
      productionOrderId: string;
      taskId: string;
      taskTitle: string;
      actorId: string;
      unlockedTaskIds: string[];
      idempotencyKey: string;
    };
  };
  "production/order.blocked": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      issueId: string;
      taskId?: string | null;
      title: string;
      severity: string;
      isCustomerVisible: boolean;
      idempotencyKey: string;
    };
  };
  "production/quality.rejected": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      inspectionId: string;
      taskId: string;
      reworkTaskId: string;
      notes?: string | null;
      idempotencyKey: string;
    };
  };
  "production/order.completed": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      customerId: string;
      idempotencyKey: string;
    };
  };
  "customer/project.approved": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      approvalId: string;
      approved: boolean;
      customerNotes?: string | null;
      idempotencyKey: string;
    };
  };
  "customer/status.updated": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      customerId: string;
      publicStageName: string;
      message: string;
      reason: "STAGE_CHANGE" | "PROMISED_DATE_CHANGED" | "BLOCKER_NOTICE" | "DELIVERY_UPDATE";
      idempotencyKey: string;
    };
  };
  "delivery/scheduled": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      customerId: string;
      deliveryId: string;
      scheduledDate: string;
      windowLabel: string;
      idempotencyKey: string;
    };
  };
  "delivery/completed": {
    data: {
      tenantId: string;
      productionOrderId: string;
      orderCode: string;
      customerId: string;
      deliveryId: string;
      idempotencyKey: string;
    };
  };
};

export type KonnexyEventName = keyof KonnexyEvents;
