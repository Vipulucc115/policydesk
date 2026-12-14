import postgres from "postgres";

// Raw SQL via postgres.js: transactions and FOR UPDATE stay explicit and readable.
// DATE columns are returned as "YYYY-MM-DD" strings (type 1082 parser below) — never JS Date.
declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
}

function make() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max: 5,
    ssl: url.includes("localhost") ? false : "require",
    types: {
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

export const sql = globalThis.__sql ?? (globalThis.__sql = make());
export type Tx = postgres.TransactionSql;
