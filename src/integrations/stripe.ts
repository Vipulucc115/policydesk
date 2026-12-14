import Stripe from "stripe";
import { sql } from "@/db/client";

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY must be a test-mode key (sk_test_...)");
  return (client ??= new Stripe(key));
}

export async function logIntegration(e: {
  direction: "IN" | "OUT";
  provider: "STRIPE" | "RESEND";
  operation: string;
  externalId?: string | null;
  policyId?: string | null;
  outcome: "OK" | "DUPLICATE_IGNORED" | "ERROR";
  summary?: Record<string, unknown>;
}) {
  await sql`INSERT INTO integration_log (direction, provider, operation, external_id, policy_id, outcome, summary)
    VALUES (${e.direction}, ${e.provider}, ${e.operation}, ${e.externalId ?? null}, ${e.policyId ?? null}, ${e.outcome}, ${sql.json((e.summary ?? {}) as never)})`;
}
