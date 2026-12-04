import "dotenv/config";
import { seedDatabaseIfEmpty } from "../src/lib/seed-data";
import { isProductionRuntime } from "../src/lib/env";

async function main() {
  if (
    isProductionRuntime() &&
    process.env.KONNEXY_ALLOW_DEMO_SEED !== "true"
  ) {
    console.error(
      "[SEGURANÇA] Seed de demonstração bloqueado em ambiente de produção. " +
        "Nunca execute dados demo em banco comercial. " +
        "(Apenas para homologação explícita, defina KONNEXY_ALLOW_DEMO_SEED=true)."
    );
    process.exit(1);
  }

  const result = await seedDatabaseIfEmpty();
  console.log("Seed Konnexy Produção:", result);
  process.exit(0);
}

main().catch((err) => {
  console.error("Erro no seed:", err);
  process.exit(1);
});
