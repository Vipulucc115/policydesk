// TECH_SPEC T4 W5: verify → insert event id (dedupe) → apply → commit, all in one DB transaction.
import type Stripe from "stripe";
import { sql } from "@/db/client";
import { applyRefundStatus, executeRefunds, paymentStatus, paymentSucceeded } from "@/server/core";
import { drainOutbox } from "@/integrations/email";
import { logIntegration, stripe } from "@/integrations/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function methodOf(pi: Stripe.PaymentIntent | null) {
  const pm = pi?.payment_method as Stripe.PaymentMethod | null;
  if (!pm) return { method: null, label: null };
  if (pm.card) return { method: "card", label: `${pm.card.brand.toUpperCase()} •••${pm.card.last4}` };
  if (pm.us_bank_account) return { method: "us_bank_account", label: `${pm.us_bank_account.bank_name ?? "Bank"} •••${pm.us_bank_account.last4}` };
  return { method: pm.type, label: pm.type };
}

export async function POST(req: Request) {
  const raw = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", process.env.STRIPE_WEBHOOK_SECRET ?? "");
  } catch (e) {
    return new Response(`Bad signature: ${String(e)}`, { status: 400 });
  }

  const obj = event.data.object as unknown as Record<string, unknown>;
  const meta = (obj.metadata ?? {}) as Record<string, string>;
  const policyId = meta.policy_id ?? null;

  // One Stripe sandbox serves every environment (local, production), and Stripe sends each event to
  // every endpoint. An event for a policy this database doesn't hold belongs to another environment:
  // acknowledge it (2xx stops Stripe retrying) and record it without touching the ledger.
  if (policyId) {
    const [known] = await sql`SELECT 1 FROM policies WHERE id::text = ${policyId}`;
    if (!known) {
      await logIntegration({ direction: "IN", provider: "STRIPE", operation: `webhook ${event.type}`, externalId: event.id, policyId: null, outcome: "OK", summary: { object: obj.id, ignored: "policy not in this environment", policy_id: policyId } });
      return Response.json({ received: true, outcome: "IGNORED_OTHER_ENV" });
    }
  }

  // Expand payment method details outside the DB transaction (network call).
  let pi: Stripe.PaymentIntent | null = null;
  if (event.type.startsWith("checkout.session.") && obj.payment_intent) {
    pi = await stripe().paymentIntents.retrieve(String(obj.payment_intent), { expand: ["payment_method"] });
  }

  try {
    const outcome = await sql.begin(async (tx) => {
      const ins = await tx`INSERT INTO stripe_events (id, type, payload) VALUES (${event.id}, ${event.type}, ${sql.json(event as never)}) ON CONFLICT (id) DO NOTHING RETURNING id`;
      if (!ins.length) return "DUPLICATE_IGNORED" as const;
      const paymentId = meta.payment_id;
      switch (event.type) {
        case "checkout.session.completed": {
          const s = event.data.object as Stripe.Checkout.Session;
          if (s.payment_status === "paid") await paymentSucceeded(tx, paymentId, { paymentIntentId: pi?.id ?? null, ...methodOf(pi) });
          else await paymentStatus(tx, paymentId, "PROCESSING");
          break;
        }
        case "checkout.session.async_payment_succeeded":
          await paymentSucceeded(tx, paymentId, { paymentIntentId: pi?.id ?? null, ...methodOf(pi) });
          break;
        case "checkout.session.async_payment_failed":
          await paymentStatus(tx, paymentId, "FAILED", pi?.last_payment_error?.message ?? "Bank payment failed");
          break;
        case "checkout.session.expired":
          await paymentStatus(tx, paymentId, "EXPIRED");
          break;
        case "payment_intent.payment_failed": {
          const p = event.data.object as Stripe.PaymentIntent;
          if (paymentId) await paymentStatus(tx, paymentId, "FAILED", p.last_payment_error?.message ?? "Payment failed");
          break;
        }
        case "refund.created":
        case "refund.updated":
        case "refund.failed": {
          const r = event.data.object as Stripe.Refund;
          await applyRefundStatus(tx, r.id, r.status ?? "pending", r.failure_reason ?? null);
          break;
        }
      }
      await tx`UPDATE stripe_events SET processed_at = now() WHERE id = ${event.id}`;
      return "OK" as const;
    });
    await logIntegration({ direction: "IN", provider: "STRIPE", operation: `webhook ${event.type}`, externalId: event.id, policyId, outcome, summary: { object: obj.id } });
    if (outcome === "OK" && policyId) await executeRefunds(policyId);
    await drainOutbox().catch(() => {});
    return Response.json({ received: true, outcome });
  } catch (e) {
    await logIntegration({ direction: "IN", provider: "STRIPE", operation: `webhook ${event.type}`, externalId: event.id, policyId, outcome: "ERROR", summary: { error: String(e) } });
    return new Response("processing failed", { status: 500 });
  }
}
