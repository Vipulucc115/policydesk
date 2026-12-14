// Regression check for the refund race seen in production (2026-12-15): five overlapping
// executeRefunds runs must call Stripe once and post one REFUND entry. Local database only.
import { config } from "dotenv";
config({ path: ".env.local" });
async function main() {
  if (!process.env.DATABASE_URL?.includes("localhost")) throw new Error("Run against the local database only.");
  const { sql } = await import("../src/db/client");
  const core = await import("../src/server/core");
  const [pay] = await sql`SELECT id, policy_id FROM payments WHERE purpose = 'BALANCE' AND status = 'SUCCEEDED' LIMIT 1`;
  const [t] = await sql`SELECT id FROM policy_transactions WHERE policy_id = ${pay.policy_id} ORDER BY seq DESC LIMIT 1`;
  await sql`INSERT INTO refunds (policy_id, payment_id, txn_id, amount_cents, idempotency_key) VALUES (${pay.policy_id}, ${pay.id}, ${t.id}, 100, ${crypto.randomUUID()})`;
  await Promise.all([1, 2, 3, 4, 5].map(() => core.executeRefunds(pay.policy_id)));
  const calls = await sql`SELECT outcome, count(*)::int AS n FROM integration_log WHERE operation = 'refunds.create' GROUP BY 1`;
  const refunds = await sql`SELECT status, stripe_refund_id IS NOT NULL AS sent FROM refunds`;
  const entries = await sql`SELECT count(*)::int AS n FROM ledger_entries WHERE type = 'REFUND'`;
  console.log("refunds.create log rows:", JSON.stringify(calls));
  console.log("refund rows:", JSON.stringify(refunds));
  console.log("REFUND ledger entries:", entries[0].n);
  await sql.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
