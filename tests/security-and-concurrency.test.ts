import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createIsolatedTestDatabase, setActiveTestDb } from "@/lib/db";
import { DEMO_CREDENTIALS, seedDatabaseIfEmpty } from "@/lib/seed-data";
import { signSessionToken, verifySessionToken } from "@/lib/auth";
import {
  assertProductionDatabaseConfig,
  getAuthSecretStrict,
} from "@/lib/env";
import { checkRateLimit, resetRateLimitsForTests } from "@/lib/rate-limit";
import {
  cancelProductionOrder,
  createCommercialOrder,
  createProductionOrderFromCommercial,
  DomainError,
  toggleChecklistItem,
  transitionTask,
  verifyPortalToken,
} from "@/lib/workflow-engine";

describe("Konnexy Produção — Auditoria de Segurança, Concorrência e Persistência", () => {
  let db: PrismaClient;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDatabase();
    db = isolated.prisma;
    cleanup = isolated.cleanup;
    await setActiveTestDb(db);
    await seedDatabaseIfEmpty();
  });

  afterAll(async () => {
    await setActiveTestDb(undefined);
    await cleanup();
  });

  it("impede inicialização em produção sem DATABASE_URL PostgreSQL válida ou sem AUTH_SECRET forte", () => {
    const origNodeEnv = process.env.NODE_ENV;
    const origVitest = process.env.VITEST;
    const origAppEnv = process.env.APP_ENV;
    const origDbUrl = process.env.DATABASE_URL;
    const origSecret = process.env.AUTH_SECRET;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.VITEST;
      process.env.APP_ENV = "production";
      process.env.DATABASE_URL = "pglite://local";
      process.env.AUTH_SECRET = "konnexy-dev-secret-change-in-production-32chars-minimum";

      expect(() => assertProductionDatabaseConfig()).toThrow(/DATABASE_URL/i);
      expect(() => getAuthSecretStrict()).toThrow(/AUTH_SECRET/i);

      process.env.DATABASE_URL = "postgresql://user:pass@ep-demo.neon.tech/neondb?sslmode=require";
      process.env.AUTH_SECRET = "prod-secret-with-more-than-32-random-characters-ok";

      expect(assertProductionDatabaseConfig()).toContain("postgresql://");
      expect(getAuthSecretStrict().length).toBeGreaterThanOrEqual(32);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
      process.env.VITEST = origVitest;
      process.env.APP_ENV = origAppEnv;
      process.env.DATABASE_URL = origDbUrl;
      process.env.AUTH_SECRET = origSecret;
    }
  });

  it("impede concorrência e conclusão duplicada quando dois funcionários alteram a mesma tarefa simultaneamente", async () => {
    const aurora = await db.tenant.findUniqueOrThrow({
      where: { slug: "aurora-moveis" },
    });
    const commercial = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.commercial.email },
    });
    const supervisor = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.supervisor.email },
    });
    const op1 = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.operator1.email },
    });
    const op2 = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.operator2.email },
    });
    const customer = await db.customer.findFirstOrThrow({
      where: { tenantId: aurora.id },
    });

    const co = await createCommercialOrder({
      tenantId: aurora.id,
      actorId: commercial.id,
      customerId: customer.id,
      orderNumber: "PED-RACE-2026-01",
      title: "Teste Concorrência Dois Operadores",
      products: [{ name: "Módulo Teste", quantity: 2, unit: "un" }],
      promisedDeliveryDate: new Date(Date.now() + 5 * 86400 * 1000),
    });

    const po = await createProductionOrderFromCommercial({
      tenantId: aurora.id,
      actorId: supervisor.id,
      actorName: supervisor.name,
      commercialOrderId: co.id,
    });

    const rootTask = po.tasks.find((t) => t.status === "READY")!;
    await transitionTask({
      tenantId: aurora.id,
      taskId: rootTask.id,
      actorId: op1.id,
      actorName: op1.name,
      action: "START",
    });

    const items = await db.taskChecklistItem.findMany({
      where: { taskId: rootTask.id },
    });
    for (const item of items) {
      await toggleChecklistItem({
        tenantId: aurora.id,
        taskId: rootTask.id,
        checklistItemId: item.id,
        actorId: op1.id,
        completed: true,
      });
    }

    // Dois funcionários tentam concluir exatamente a mesma tarefa em paralelo
    const [res1, res2] = await Promise.allSettled([
      transitionTask({
        tenantId: aurora.id,
        taskId: rootTask.id,
        actorId: op1.id,
        actorName: op1.name,
        action: "COMPLETE",
        confirmed: true,
      }),
      transitionTask({
        tenantId: aurora.id,
        taskId: rootTask.id,
        actorId: op2.id,
        actorName: op2.name,
        action: "COMPLETE",
        confirmed: true,
      }),
    ]);

    const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
    const rejected = [res1, res2].filter((r) => r.status === "rejected");

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
  });

  it("rejeita sessão JWT expirada, token revogado do cliente, ordem cancelada e excedente de rate limit", async () => {
    // 1. Sessão expirada (autoLogoutAt no passado)
    const expiredJwt = await signSessionToken(
      {
        userId: "u-exp",
        tenantId: "t-exp",
        role: "OPERATOR",
        name: "Expirado",
        email: "exp@aurora.com.br",
        sectorId: null,
        autoLogoutAt: Date.now() - 5000,
      },
      60
    );
    const verified = await verifySessionToken(expiredJwt);
    expect(verified).toBeNull();

    // 2. Token revogado do cliente
    const aurora = await db.tenant.findUniqueOrThrow({
      where: { slug: "aurora-moveis" },
    });
    const commercial = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.commercial.email },
    });
    const supervisor = await db.user.findUniqueOrThrow({
      where: { email: DEMO_CREDENTIALS.aurora.supervisor.email },
    });
    const customer = await db.customer.findFirstOrThrow({
      where: { tenantId: aurora.id },
    });

    const co = await createCommercialOrder({
      tenantId: aurora.id,
      actorId: commercial.id,
      customerId: customer.id,
      orderNumber: "PED-REV-2026-01",
      title: "Teste Revogação e Cancelamento",
      products: [{ name: "Painel Ripado", quantity: 1, unit: "un" }],
      promisedDeliveryDate: new Date(Date.now() + 6 * 86400 * 1000),
    });

    const po = await createProductionOrderFromCommercial({
      tenantId: aurora.id,
      actorId: supervisor.id,
      actorName: supervisor.name,
      commercialOrderId: co.id,
    });

    await db.customerPortalToken.updateMany({
      where: { productionOrderId: po.order.id },
      data: { revokedAt: new Date() },
    });

    await expect(verifyPortalToken(po.portalToken)).rejects.toMatchObject({
      code: "TOKEN_REVOKED",
    });

    // 3. Cancelamento atômico da ordem bloqueia movimentações posteriores
    const cancelled = await cancelProductionOrder({
      tenantId: aurora.id,
      productionOrderId: po.order.id,
      actorId: supervisor.id,
      actorName: supervisor.name,
      reason: "Cliente desistiu antes da fabricação",
    });
    expect(cancelled.status).toBe("CANCELLED");

    const rootTask = po.tasks.find((t) => t.status === "READY")!;
    await expect(
      transitionTask({
        tenantId: aurora.id,
        taskId: rootTask.id,
        actorId: supervisor.id,
        actorName: supervisor.name,
        action: "START",
      })
    ).rejects.toBeInstanceOf(DomainError);

    // 4. Rate limiting bloqueia tentativas repetidas
    resetRateLimitsForTests();
    for (let i = 0; i < 3; i++) {
      expect(
        checkRateLimit({ key: "test-login:1.2.3.4", maxRequests: 3, windowMs: 60_000 })
          .allowed
      ).toBe(true);
    }
    expect(
      checkRateLimit({ key: "test-login:1.2.3.4", maxRequests: 3, windowMs: 60_000 })
        .allowed
    ).toBe(false);
  });

  it("valida persistência real em disco após reinicialização completa do backend/banco", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "konnexy-restart-"));
    try {
      // Instância 1: cria registro e encerra completamente
      const instance1 = await createIsolatedTestDatabase(tmpDir);
      await instance1.prisma.tenant.create({
        data: {
          name: "Empresa Persistência Restart",
          slug: "persistencia-restart",
          plan: "PRO",
        },
      });
      await instance1.cleanup();

      // Instância 2 (simulando reinicialização do backend): reabre o mesmo banco
      const instance2 = await createIsolatedTestDatabase(tmpDir);
      const found = await instance2.prisma.tenant.findUnique({
        where: { slug: "persistencia-restart" },
      });
      expect(found?.name).toBe("Empresa Persistência Restart");
      await instance2.cleanup();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
