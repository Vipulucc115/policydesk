import "dotenv/config";
import { config } from "dotenv";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

config({ path: ".env.local" });

async function main() {
  const url = process.env.DATABASE_URL!;
  const u = new URL(url);
  u.searchParams.delete("channel_binding");
  u.hostname = u.hostname.replace("-pooler", ""); // schema changes go to the direct endpoint
  const local = u.hostname === "localhost";
  const sql = postgres(u.toString(), { ssl: local ? false : "require", max: 1 });
  await sql`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, at timestamptz DEFAULT now())`;
  const dir = join(process.cwd(), "src/db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    const [done] = await sql`SELECT 1 FROM _migrations WHERE name = ${f}`;
    if (done) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, f), "utf8"));
      await tx`INSERT INTO _migrations (name) VALUES (${f})`;
    });
    console.log("applied", f);
  }
  await sql.end();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
