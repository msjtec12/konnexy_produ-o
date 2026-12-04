export type RuntimeEnv = "development" | "preview" | "production" | "test";

export function getRuntimeEnv(): RuntimeEnv {
  if (process.env.NODE_ENV === "test" || process.env.VITEST) {
    return "test";
  }
  const explicit = (
    process.env.APP_ENV ||
    process.env.VERCEL_ENV ||
    process.env.NODE_ENV ||
    "development"
  ).toLowerCase();

  if (explicit === "production") return "production";
  if (explicit === "preview" || explicit === "staging") return "preview";
  return "development";
}

export function isProductionRuntime(): boolean {
  return getRuntimeEnv() === "production";
}

export function isDemoModeEnabled(): boolean {
  if (isProductionRuntime()) {
    return process.env.KONNEXY_ALLOW_DEMO_MODE === "true";
  }
  return process.env.KONNEXY_ALLOW_DEMO_MODE !== "false";
}

export function isValidPostgresUrl(url: string | undefined): boolean {
  if (!url) return false;
  return (
    url.startsWith("postgresql://") ||
    url.startsWith("postgres://")
  );
}

export function assertProductionDatabaseConfig(): string {
  const dbUrl = process.env.DATABASE_URL?.trim();
  const runtime = getRuntimeEnv();

  if (runtime === "production") {
    if (!isValidPostgresUrl(dbUrl)) {
      throw new Error(
        "[KONNEXY INFRA] DATABASE_URL inválida ou ausente em produção. " +
          "Fallback PGlite /tmp é proibido em ambiente comercial. " +
          "Configure uma URL PostgreSQL válida (Neon: postgresql://...)."
      );
    }
    return dbUrl!;
  }

  return dbUrl || "pglite://local";
}

export function getAuthSecretStrict(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  const runtime = getRuntimeEnv();

  if (runtime === "production") {
    if (
      !configured ||
      configured.length < 32 ||
      configured.includes("konnexy-dev-secret")
    ) {
      throw new Error(
        "[KONNEXY SECURITY] AUTH_SECRET ausente, fraca (< 32 caracteres) ou padrão de desenvolvimento em produção."
      );
    }
    return configured;
  }

  return (
    configured || "konnexy-dev-secret-change-in-production-32chars-minimum"
  );
}
