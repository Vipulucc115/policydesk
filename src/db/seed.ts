// Seed (TECH_SPEC T7 Q2). Goes through the production use cases; payments are real Stripe test PaymentIntents.
// Customers are well-known FICTIONAL companies (the brief requires fictional data).
import { config } from "dotenv";
config({ path: ".env.local" });

const AS_OF = new Date("2026-12-15T12:00:00Z"); // fixed so the scenario numbers never change

async function main() {
  const { sql } = await import("./client");
  const bcrypt = (await import("bcryptjs")).default;
  const core = await import("../server/core");
  const password = process.env.SEED_DEMO_PASSWORD || "PolicyDeskDemo!2026";

  const [exists] = await sql`SELECT 1 FROM users LIMIT 1`;
  if (exists) {
    console.log("Already seeded. Run `npm run db:reset` to start over.");
    return sql.end();
  }
  const hash = await bcrypt.hash(password, 10);
  await sql`INSERT INTO users (email, name, role, password_hash) VALUES ('alex@broker.test', 'Alex Rivera', 'BROKER', ${hash}), ('sam@broker.test', 'Sam Chen', 'BROKER', ${hash})`;
  const [alex] = await sql`SELECT id FROM users WHERE email = 'alex@broker.test'`;
  const actor = { type: "USER" as const, userId: alex.id as string };

  const piedPiper = await core.createCustomer({ legalName: "Pied Piper, Inc.", contactName: "Richard Hendricks", email: "richard@piedpiper.example", street: "5230 Newell Road", city: "Palo Alto", state: "CA", zip: "94303", industry: "SAAS" }, password);
  await core.createCustomer({ legalName: "Hooli, Inc.", contactName: "Gavin Belson", email: "gavin@hooli.example", street: "1 Hooli Way", city: "Mountain View", state: "CA", zip: "94043", industry: "AI_ML" }, password);
  await core.createCustomer({ legalName: "Stark Industries", contactName: "Pepper Potts", email: "pepper@stark.example", street: "200 Park Avenue", city: "New York", state: "NY", zip: "10166", industry: "FINTECH" }, password);

  // Scenario policy (BUSINESS_SPEC 7 K9): 2026-11-01 → 2027-11-01, BASE + EXTORTION, paid; SOCIAL_ENG from 2026-11-23, paid.
  const policyId = await core.issueQuote({ customerId: piedPiper, start: "2026-11-01", addons: ["EXTORTION"], noKnownLoss: true, actor, now: AS_OF });
  await pay(policyId, "BIND");
  await core.addCoverage({ policyId, codes: ["SOCIAL_ENG"], effective: "2026-11-23", noKnownLoss: true, actor, requestId: crypto.randomUUID(), now: AS_OF });
  await pay(policyId, "BALANCE");

  const [b] = await sql`SELECT SUM(amount_cents)::bigint AS b FROM ledger_entries WHERE policy_id = ${policyId}`;
  console.log(`Seeded. Pied Piper policy balance: ${b.b} cents (expected 0).`);
  await sql.end();

  async function pay(pid: string, purpose: "BIND" | "BALANCE") {
    const amount = purpose === "BIND" ? await core.quoteTotal(sql, pid) : Number((await sql`SELECT SUM(amount_cents)::bigint AS b FROM ledger_entries WHERE policy_id = ${pid}`)[0].b);
    const [row] = await sql`INSERT INTO payments (policy_id, purpose, source, amount_cents, status) VALUES (${pid}, ${purpose}, 'SEED', ${amount}, 'PROCESSING') RETURNING id`;
    let piId: string | null = null;
    let label = "VISA •••4242 (seed)";
    const key = process.env.STRIPE_SECRET_KEY ?? "";
    if (key.startsWith("sk_test_") && key.length > 12) {
      const { stripe } = await import("../integrations/stripe");
      const pi = await stripe().paymentIntents.create(
        { amount, currency: "usd", payment_method: "pm_card_visa", confirm: true, automatic_payment_methods: { enabled: true, allow_redirects: "never" }, metadata: { payment_id: row.id, policy_id: pid, seed: "true" } },
        { idempotencyKey: `seed-${row.id}` },
      );
      piId = pi.id;
      label = "VISA •••4242";
      await sql`INSERT INTO integration_log (direction, provider, operation, external_id, policy_id, outcome, summary) VALUES ('OUT', 'STRIPE', 'paymentIntents.create (seed)', ${pi.id}, ${pid}, 'OK', ${sql.json({ amount_cents: amount, status: pi.status })})`;
    } else {
      console.warn("STRIPE_SECRET_KEY not set — seed payment recorded WITHOUT a Stripe PaymentIntent (re-seed after adding the key).");
    }
    await sql.begin((tx) => core.paymentSucceeded(tx, row.id, { paymentIntentId: piId, method: "card", label }));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
