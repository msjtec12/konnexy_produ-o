import fs from "fs";
import path from "path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { PrismaClient } from "@/generated/prisma/client";
import {
  assertProductionDatabaseConfig,
  isProductionRuntime,
  isValidPostgresUrl,
} from "./env";

type GlobalPrismaStore = {
  prisma?: PrismaClient;
  pglite?: PGlite;
  pgliteInitialized?: Promise<void>;
};

const globalStore = globalThis as unknown as GlobalPrismaStore;

function getInitMigrationSql(): string {
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(
      `Diretório de migrações não encontrado em ${migrationsDir}. Execute a geração da migration inicial.`
    );
  }

  const folders = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const sqlChunks: string[] = [];
  for (const folder of folders) {
    const file = path.join(migrationsDir, folder, "migration.sql");
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
      sqlChunks.push(content);
    }
  }

  if (sqlChunks.length === 0) {
    throw new Error("Nenhum arquivo migration.sql encontrado em prisma/migrations.");
  }

  return sqlChunks.join("\n\n");
}

async function ensurePgliteSchema(pglite: PGlite): Promise<void> {
  await pglite.waitReady;
  const check = await pglite.query<{ exists: string | null }>(
    `SELECT to_regclass('public."Tenant"') AS exists;`
  );
  if (!check.rows[0]?.exists) {
    const sql = getInitMigrationSql();
    await pglite.exec(sql);
  }
}

export function isPgliteUrl(url: string | undefined): boolean {
  if (!url) return true;
  return url.startsWith("pglite://");
}

export async function createIsolatedTestDatabase(dataDir = "memory://"): Promise<{
  prisma: PrismaClient;
  pglite: PGlite;
  cleanup: () => Promise<void>;
}> {
  if (dataDir !== "memory://") {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const pglite = new PGlite(dataDir);
  await ensurePgliteSchema(pglite);
  const adapter = new PrismaPGlite(pglite);
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    pglite,
    cleanup: async () => {
      await prisma.$disconnect();
      await pglite.close();
    },
  };
}

function getOrCreateClient(): PrismaClient {
  if (globalStore.prisma) {
    return globalStore.prisma;
  }

  // Em produção comercial, valida estritamente DATABASE_URL PostgreSQL real (Neon/Postgres)
  // e proíbe fallback PGlite ou /tmp.
  const dbUrl = assertProductionDatabaseConfig();

  if (isValidPostgresUrl(dbUrl)) {
    const adapter = new PrismaPg({ connectionString: dbUrl });
    const client = new PrismaClient({ adapter });
    globalStore.prisma = client;
    return client;
  }

  if (isProductionRuntime()) {
    throw new Error(
      "[KONNEXY INFRA] PGlite não pode ser utilizado em produção comercial."
    );
  }

  const localBaseDir =
    process.env.KONNEXY_DATA_DIR?.trim() ||
    path.join(process.cwd(), ".data");

  const dataDir =
    dbUrl === "pglite://memory"
      ? "memory://"
      : path.join(localBaseDir, "pglite");

  if (dataDir !== "memory://") {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const pglite = new PGlite(dataDir);
  globalStore.pglite = pglite;
  globalStore.pgliteInitialized = ensurePgliteSchema(pglite);

  const adapter = new PrismaPGlite(pglite);
  const client = new PrismaClient({ adapter });
  globalStore.prisma = client;
  return client;
}

export async function getDb(): Promise<PrismaClient> {
  const client = getOrCreateClient();
  if (globalStore.pgliteInitialized) {
    await globalStore.pgliteInitialized;
  }
  return client;
}

export async function setActiveTestDb(client: PrismaClient | undefined): Promise<void> {
  globalStore.prisma = client;
  globalStore.pgliteInitialized = undefined;
}
