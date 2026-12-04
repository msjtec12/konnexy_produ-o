import { getDb } from "./db";
import { hashSecret, sha256 } from "./crypto";

export const DEMO_CREDENTIALS = {
  master: { email: "master@konnexy.com.br", pass: "Konnexy@2026" },
  aurora: {
    admin: { email: "admin@aurora.com.br", pass: "Aurora@2026" },
    commercial: { email: "comercial@aurora.com.br", pass: "Aurora@2026" },
    supervisor: { email: "supervisor@aurora.com.br", pass: "Aurora@2026" },
    operator1: { email: "carlos@aurora.com.br", pass: "Aurora@2026", pin: "1234" },
    operator2: { email: "maria@aurora.com.br", pass: "Aurora@2026", pin: "5678" },
    terminal: { code: "TERM-FABRICA-01", token: "AURORA-TERM-KEY-01" },
    tvToken: "TV-AURORA-2026",
    demoPortalToken: "aurora-demo-token-2026",
    demoCustomerVerificationCode: "4321",
  },
  horizonte: {
    admin: { email: "admin@horizonte.com.br", pass: "Horizonte@2026" },
  },
};

export async function seedDatabaseIfEmpty() {
  const db = await getDb();
  const existingMaster = await db.user.findUnique({
    where: { email: DEMO_CREDENTIALS.master.email },
  });
  if (existingMaster) {
    return { seeded: false, message: "Banco já inicializado." };
  }

  const [
    masterPassHash,
    auroraPassHash,
    horizontePassHash,
    pin1Hash,
    pin2Hash,
  ] = await Promise.all([
    hashSecret(DEMO_CREDENTIALS.master.pass),
    hashSecret(DEMO_CREDENTIALS.aurora.admin.pass),
    hashSecret(DEMO_CREDENTIALS.horizonte.admin.pass),
    hashSecret(DEMO_CREDENTIALS.aurora.operator1.pin),
    hashSecret(DEMO_CREDENTIALS.aurora.operator2.pin),
  ]);

  // 1. Master Admin
  await db.user.create({
    data: {
      email: DEMO_CREDENTIALS.master.email,
      name: "Admin Konnexy Master",
      passwordHash: masterPassHash,
      role: "MASTER_ADMIN",
    },
  });

  // 2. Tenant A: Aurora Móveis Planejados
  const aurora = await db.tenant.create({
    data: {
      name: "Aurora Móveis Planejados",
      slug: "aurora-moveis",
      plan: "ENTERPRISE",
      primaryColor: "#0f172a",
      accentColor: "#0284c7",
      tvTokenHash: sha256(DEMO_CREDENTIALS.aurora.tvToken),
    },
  });

  // Setores Aurora
  const sectorDefs = [
    { name: "Conferência Técnica", code: "CONF", color: "#6366f1", hours: 24, units: 15 },
    { name: "Separação de Materiais", code: "SEP", color: "#0ea5e9", hours: 32, units: 25 },
    { name: "Fabricação & Corte", code: "FAB", color: "#f59e0b", hours: 64, units: 40 },
    { name: "Acabamento & Pintura", code: "ACAB", color: "#ec4899", hours: 48, units: 30 },
    { name: "Inspeção de Qualidade", code: "INSP", color: "#10b981", hours: 24, units: 20 },
    { name: "Expedição & Logística", code: "EXP", color: "#8b5cf6", hours: 24, units: 20 },
    { name: "Instalação em Campo", code: "INST", color: "#14b8a6", hours: 40, units: 12 },
  ];

  const sectorsByCode: Record<string, string> = {};
  for (const s of sectorDefs) {
    const created = await db.sector.create({
      data: {
        tenantId: aurora.id,
        name: s.name,
        code: s.code,
        color: s.color,
        dailyCapacityHours: s.hours,
        dailyCapacityUnits: s.units,
      },
    });
    sectorsByCode[s.code] = created.id;
  }

  // Usuários Aurora
  const adminUser = await db.user.create({
    data: {
      tenantId: aurora.id,
      email: DEMO_CREDENTIALS.aurora.admin.email,
      name: "Renata Almeida (Admin)",
      passwordHash: auroraPassHash,
      role: "ADMIN",
    },
  });

  const commercialUser = await db.user.create({
    data: {
      tenantId: aurora.id,
      email: DEMO_CREDENTIALS.aurora.commercial.email,
      name: "Lucas Ferreira (Comercial)",
      passwordHash: auroraPassHash,
      role: "COMMERCIAL",
    },
  });

  const supervisorUser = await db.user.create({
    data: {
      tenantId: aurora.id,
      email: DEMO_CREDENTIALS.aurora.supervisor.email,
      name: "Marcos Oliveira (Supervisor)",
      passwordHash: auroraPassHash,
      role: "SUPERVISOR",
      pinHash: pin2Hash,
    },
  });

  const op1 = await db.user.create({
    data: {
      tenantId: aurora.id,
      sectorId: sectorsByCode["FAB"],
      email: DEMO_CREDENTIALS.aurora.operator1.email,
      name: "Carlos Souza",
      passwordHash: auroraPassHash,
      pinHash: pin1Hash,
      role: "OPERATOR",
    },
  });

  const op2 = await db.user.create({
    data: {
      tenantId: aurora.id,
      sectorId: sectorsByCode["ACAB"],
      email: DEMO_CREDENTIALS.aurora.operator2.email,
      name: "Maria Santos",
      passwordHash: auroraPassHash,
      pinHash: pin2Hash,
      role: "OPERATOR",
    },
  });

  // Terminal Autorizado
  await db.authorizedTerminal.create({
    data: {
      tenantId: aurora.id,
      sectorId: sectorsByCode["FAB"],
      name: "Tablet Bancada Corte 01",
      code: DEMO_CREDENTIALS.aurora.terminal.code,
      tokenHash: sha256(DEMO_CREDENTIALS.aurora.terminal.token),
      autoLogoutMinutes: 15,
    },
  });

  // Fluxo Publicado com 7 etapas internas -> 6 etapas públicas
  const workflow = await db.workflowTemplate.create({
    data: {
      tenantId: aurora.id,
      name: "Fluxo Padrão Sob Encomenda v1",
      version: 1,
      status: "PUBLISHED",
      isDefault: true,
    },
  });

  const publicStageDefs = [
    {
      slug: "pedido-confirmado",
      name: "Pedido confirmado",
      description: "Recebemos seu pedido e conferimos as especificações técnicas.",
      color: "#6366f1",
      orderIndex: 0,
    },
    {
      slug: "em-preparacao",
      name: "Em preparação",
      description: "Materiais e insumos estão sendo separados pela nossa equipe.",
      color: "#0ea5e9",
      orderIndex: 1,
    },
    {
      slug: "em-fabricacao",
      name: "Em fabricação",
      description: "Seu pedido está em produção e acabamento na fábrica.",
      color: "#f59e0b",
      orderIndex: 2,
    },
    {
      slug: "preparando-entrega",
      name: "Preparando entrega",
      description: "Inspeção final concluída e pedido em preparação para expedição.",
      color: "#8b5cf6",
      orderIndex: 3,
    },
    {
      slug: "instalacao-agendada",
      name: "Instalação agendada",
      description: "Entrega e instalação programadas com nossa equipe técnica.",
      color: "#14b8a6",
      orderIndex: 4,
    },
    {
      slug: "finalizado",
      name: "Finalizado",
      description: "Pedido entregue e instalado com sucesso.",
      color: "#10b981",
      orderIndex: 5,
    },
  ];

  const pubBySlug: Record<string, string> = {};
  for (const ps of publicStageDefs) {
    const created = await db.publicStage.create({
      data: {
        tenantId: aurora.id,
        workflowTemplateId: workflow.id,
        ...ps,
        notifyCustomerByDefault: true,
      },
    });
    pubBySlug[ps.slug] = created.id;
  }

  const nodeDefs = [
    {
      key: "conferencia",
      name: "Conferência",
      sectorCode: "CONF",
      publicSlug: "pedido-confirmado",
      x: 40,
      y: 120,
      hours: 2,
      checklist: ["Conferir medidas do projeto", "Validar acabamentos contratados"],
      notifyCustomerOnEnter: true,
      exposeBlockersToCustomer: false,
      isQualityGate: false,
      requiresConfirmation: false,
    },
    {
      key: "separacao-materiais",
      name: "Separação de materiais",
      sectorCode: "SEP",
      publicSlug: "em-preparacao",
      x: 280,
      y: 120,
      hours: 3,
      checklist: ["Separar chapas e ferragens", "Conferir lote e integridade"],
      notifyCustomerOnEnter: true,
      exposeBlockersToCustomer: false,
      isQualityGate: false,
      requiresConfirmation: false,
    },
    {
      key: "fabricacao",
      name: "Fabricação",
      sectorCode: "FAB",
      publicSlug: "em-fabricacao",
      x: 520,
      y: 120,
      hours: 8,
      checklist: ["Executar plano de corte", "Validar furação e usinagem"],
      notifyCustomerOnEnter: true,
      exposeBlockersToCustomer: false,
      isQualityGate: false,
      requiresConfirmation: true,
    },
    {
      key: "acabamento",
      name: "Acabamento",
      sectorCode: "ACAB",
      publicSlug: "em-fabricacao",
      x: 760,
      y: 120,
      hours: 6,
      checklist: ["Aplicar fita de borda", "Revisar superfície e limpeza"],
      notifyCustomerOnEnter: false,
      exposeBlockersToCustomer: false,
      isQualityGate: false,
      requiresConfirmation: false,
    },
    {
      key: "inspecao",
      name: "Inspeção",
      sectorCode: "INSP",
      publicSlug: "preparando-entrega",
      x: 1000,
      y: 120,
      hours: 2,
      checklist: ["Checklist dimensional final", "Registrar foto de qualidade"],
      notifyCustomerOnEnter: true,
      exposeBlockersToCustomer: false,
      isQualityGate: true,
      requiresConfirmation: true,
    },
    {
      key: "expedicao",
      name: "Expedição",
      sectorCode: "EXP",
      publicSlug: "preparando-entrega",
      x: 1240,
      y: 120,
      hours: 2,
      checklist: ["Embalar volumes com etiqueta", "Conferir romaneio de saída"],
      notifyCustomerOnEnter: false,
      exposeBlockersToCustomer: false,
      isQualityGate: false,
      requiresConfirmation: true,
    },
    {
      key: "instalacao",
      name: "Instalação",
      sectorCode: "INST",
      publicSlug: "instalacao-agendada",
      x: 1480,
      y: 120,
      hours: 5,
      checklist: ["Montagem e nivelamento", "Limpeza do ambiente e entrega"],
      notifyCustomerOnEnter: true,
      exposeBlockersToCustomer: true,
      isQualityGate: false,
      requiresConfirmation: true,
    },
  ];

  const nodesByKey: Record<string, string> = {};
  for (const n of nodeDefs) {
    const created = await db.workflowStageNode.create({
      data: {
        tenantId: aurora.id,
        workflowTemplateId: workflow.id,
        sectorId: sectorsByCode[n.sectorCode],
        publicStageId: pubBySlug[n.publicSlug],
        key: n.key,
        name: n.name,
        positionX: n.x,
        positionY: n.y,
        estimatedHours: n.hours,
        defaultChecklistJson: JSON.stringify(n.checklist),
        notifyCustomerOnEnter: n.notifyCustomerOnEnter,
        exposeBlockersToCustomer: n.exposeBlockersToCustomer,
        exposeDelaysToCustomer: true,
        exposeReworkToCustomer: false,
        isQualityGate: n.isQualityGate,
        requiresConfirmation: n.requiresConfirmation,
      },
    });
    nodesByKey[n.key] = created.id;
  }

  const edgePairs: [string, string][] = [
    ["conferencia", "separacao-materiais"],
    ["separacao-materiais", "fabricacao"],
    ["fabricacao", "acabamento"],
    ["acabamento", "inspecao"],
    ["inspecao", "expedicao"],
    ["expedicao", "instalacao"],
  ];

  for (const [src, dst] of edgePairs) {
    await db.workflowStageEdge.create({
      data: {
        tenantId: aurora.id,
        workflowTemplateId: workflow.id,
        sourceNodeId: nodesByKey[src],
        targetNodeId: nodesByKey[dst],
        label: "Libera próxima etapa",
      },
    });
  }

  // Clientes Aurora
  const customer1 = await db.customer.create({
    data: {
      tenantId: aurora.id,
      name: "Juliana Costa Arquitetura",
      email: "juliana@costaarq.com.br",
      phone: "+5511998874321",
      verificationCode: DEMO_CREDENTIALS.aurora.demoCustomerVerificationCode,
      consentEmail: true,
      consentWhatsapp: true,
      consentWebPush: false,
    },
  });

  // Pedido Demo + Ordem Demo Ativa (para demonstração imediata nas 6 interfaces)
  const promisedDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const demoCommercial = await db.commercialOrder.create({
    data: {
      tenantId: aurora.id,
      customerId: customer1.id,
      orderNumber: "PED-2026-0101",
      title: "Cozinha Planejada Residência Jardins",
      description: "Armários inferiores, torre quente e ilha em MDF Freijó + Laca Off-White.",
      productsJson: JSON.stringify([
        { name: "Módulo Ilha Central Freijó", sku: "ILH-01", quantity: 1, unit: "un" },
        { name: "Armários Aéreos Laca Off-White", sku: "AER-04", quantity: 4, unit: "un" },
        { name: "Torre Quente Forno/Micro", sku: "TOR-01", quantity: 1, unit: "un" },
      ]),
      internalCostCents: 1450000, // R$ 14.500 (restrito ao /admin)
      totalValueCents: 2890000, // R$ 28.900 (restrito ao /admin)
      promisedDeliveryDate: promisedDate,
      status: "IN_PRODUCTION",
      createdById: commercialUser.id,
    },
  });

  const demoProdOrder = await db.productionOrder.create({
    data: {
      tenantId: aurora.id,
      commercialOrderId: demoCommercial.id,
      workflowTemplateId: workflow.id,
      code: "OP-2026-0001",
      qrCodePayload: "KONNEXY:OP:AURORA:OP-2026-0001",
      status: "IN_PROGRESS",
      priority: "HIGH",
      currentPublicStageId: pubBySlug["em-fabricacao"],
      plannedStartDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      estimatedCompletionDate: promisedDate,
      promisedDeliveryDate: promisedDate,
      createdById: supervisorUser.id,
    },
  });

  await db.customerPortalToken.create({
    data: {
      tenantId: aurora.id,
      productionOrderId: demoProdOrder.id,
      tokenHash: sha256(DEMO_CREDENTIALS.aurora.demoPortalToken),
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  });

  // Cria tarefas da ordem demo: conferência e separação concluídas, fabricação pronta/em progresso
  const demoTaskConfigs: Array<{
    key: string;
    status: "COMPLETED" | "IN_PROGRESS" | "READY" | "LOCKED";
    assigneeId: string;
    completedQty: number;
  }> = [
    { key: "conferencia", status: "COMPLETED", assigneeId: op1.id, completedQty: 6 },
    { key: "separacao-materiais", status: "COMPLETED", assigneeId: op1.id, completedQty: 6 },
    { key: "fabricacao", status: "IN_PROGRESS", assigneeId: op1.id, completedQty: 3 },
    { key: "acabamento", status: "LOCKED", assigneeId: op2.id, completedQty: 0 },
    { key: "inspecao", status: "LOCKED", assigneeId: op2.id, completedQty: 0 },
    { key: "expedicao", status: "LOCKED", assigneeId: op2.id, completedQty: 0 },
    { key: "instalacao", status: "LOCKED", assigneeId: op2.id, completedQty: 0 },
  ];

  for (const cfg of demoTaskConfigs) {
    const def = nodeDefs.find((n) => n.key === cfg.key)!;
    const t = await db.productionTask.create({
      data: {
        tenantId: aurora.id,
        productionOrderId: demoProdOrder.id,
        stageNodeId: nodesByKey[cfg.key],
        sectorId: sectorsByCode[def.sectorCode],
        title: def.name,
        status: cfg.status,
        priority: "HIGH",
        assignedToId: cfg.assigneeId,
        plannedQuantity: 6,
        completedQuantity: cfg.completedQty,
        isPartial: cfg.completedQty > 0 && cfg.completedQty < 6,
        dueDate: promisedDate,
        startedAt: cfg.status !== "LOCKED" ? new Date(Date.now() - 3600 * 1000) : null,
        completedAt: cfg.status === "COMPLETED" ? new Date(Date.now() - 1800 * 1000) : null,
      },
    });

    await db.taskChecklistItem.createMany({
      data: def.checklist.map((label) => ({
        tenantId: aurora.id,
        taskId: t.id,
        label,
        required: true,
        completed: cfg.status === "COMPLETED",
      })),
    });
  }

  await db.publicTimelineEntry.createMany({
    data: [
      {
        tenantId: aurora.id,
        productionOrderId: demoProdOrder.id,
        publicStageId: pubBySlug["pedido-confirmado"],
        title: "Pedido confirmado",
        message: "Especificações técnicas conferidas e aprovadas para início.",
        eventType: "STAGE_UPDATE",
        createdAt: new Date(Date.now() - 48 * 3600 * 1000),
      },
      {
        tenantId: aurora.id,
        productionOrderId: demoProdOrder.id,
        publicStageId: pubBySlug["em-preparacao"],
        title: "Em preparação",
        message: "Chapas MDF Freijó e ferragens separadas no estoque.",
        eventType: "STAGE_UPDATE",
        createdAt: new Date(Date.now() - 24 * 3600 * 1000),
      },
      {
        tenantId: aurora.id,
        productionOrderId: demoProdOrder.id,
        publicStageId: pubBySlug["em-fabricacao"],
        title: "Em fabricação",
        message: "Módulos iniciados no setor de fabricação e corte CNC.",
        eventType: "STAGE_UPDATE",
        createdAt: new Date(Date.now() - 2 * 3600 * 1000),
      },
    ],
  });

  await db.customerProjectApproval.create({
    data: {
      tenantId: aurora.id,
      productionOrderId: demoProdOrder.id,
      title: "Prancha Executiva — Ilha Central e Torre Quente (Rev. 02)",
      documentUrl: "/docs/projeto-demo.pdf",
      status: "PENDING",
    },
  });

  await db.taskAttachment.create({
    data: {
      tenantId: aurora.id,
      productionOrderId: demoProdOrder.id,
      kind: "PROJECT_DOC",
      title: "Caderno Técnico Cozinha Jardins v2",
      fileUrl: "data:text/plain;base64,UHJvamV0byBUZWNuaWNvIENvemluaGEgSmFyZGlucyB2Mg==",
      mimeType: "text/plain",
      isCustomerVisible: true,
      uploadedById: adminUser.id,
    },
  });

  // 3. Tenant B: Horizonte Esquadrias (para demonstrar isolamento multi-tenant no /master)
  const horizonte = await db.tenant.create({
    data: {
      name: "Horizonte Esquadrias Metálicas",
      slug: "horizonte-esquadrias",
      plan: "PRO",
      primaryColor: "#1e293b",
      accentColor: "#ea580c",
      tvTokenHash: sha256("TV-HORIZONTE-2026"),
    },
  });

  await db.user.create({
    data: {
      tenantId: horizonte.id,
      email: DEMO_CREDENTIALS.horizonte.admin.email,
      name: "Bruno Mendes (Admin Horizonte)",
      passwordHash: horizontePassHash,
      role: "ADMIN",
    },
  });

  return { seeded: true, tenantId: aurora.id, demoOrderId: demoProdOrder.id };
}
