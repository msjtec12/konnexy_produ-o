import "dotenv/config";
import { seedDatabaseIfEmpty } from "../src/lib/seed-data";

async function main() {
  const result = await seedDatabaseIfEmpty();
  console.log("Seed Konnexy Produção:", result);
  process.exit(0);
}

main().catch((err) => {
  console.error("Erro no seed:", err);
  process.exit(1);
});
