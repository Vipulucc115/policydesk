import { config } from "dotenv";
import postgres from "postgres";
config({ path: ".env.local" });

async function main() {
  const url = process.env.DATABASE_URL!;
  if (!url.includes("localhost") && process.env.ALLOW_REMOTE_RESET !== "1") throw new Error("Refusing to reset a non-local database (set ALLOW_REMOTE_RESET=1).");
  const u = new URL(url);
  u.searchParams.delete("channel_binding");
  u.hostname = u.hostname.replace("-pooler", ""); // schema changes go to the direct endpoint
  const local = u.hostname === "localhost";
  const sql = postgres(u.toString(), { ssl: local ? false : "require", max: 1, onnotice: () => {} });
  await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await sql.end();
  console.log("database reset");
}
main();
