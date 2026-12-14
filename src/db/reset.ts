import { config } from "dotenv";
import postgres from "postgres";
config({ path: ".env.local" });

async function main() {
  const url = process.env.DATABASE_URL!;
  if (!url.includes("localhost") && process.env.ALLOW_REMOTE_RESET !== "1") throw new Error("Refusing to reset a non-local database (set ALLOW_REMOTE_RESET=1).");
  const sql = postgres(url, { ssl: url.includes("localhost") ? false : "require", max: 1, onnotice: () => {} });
  await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await sql.end();
  console.log("database reset");
}
main();
