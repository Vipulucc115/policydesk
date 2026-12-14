import postgres from "postgres";

// Raw SQL via postgres.js: transactions and FOR UPDATE stay explicit and readable.
// DATE columns are returned as "YYYY-MM-DD" strings (type 1082 parser below) — never JS Date.
declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
}

function make() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  // Neon adds channel_binding=require, which postgres.js would forward as an unknown server setting.
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  const url = u.toString();
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  return postgres(url, {
    max: local ? 5 : 3,
    ssl: local ? false : "require",
    // Neon's pooler (PgBouncer, transaction mode) cannot hold prepared statements across transactions.
    prepare: !u.hostname.includes("-pooler"),
    types: {
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

export const sql = globalThis.__sql ?? (globalThis.__sql = make());
export type Tx = postgres.TransactionSql;
