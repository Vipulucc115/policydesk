// Outbox + Resend (TECH_SPEC T4 W7, T5 R-1..R-4).
import { Resend } from "resend";
import { sql, type Tx } from "@/db/client";
import { logIntegration } from "./stripe";

const SUBJECT: Record<string, (p: Record<string, string>) => string> = {
  PAYMENT_RECEIPT: (p) => (p.bound ? `Your coverage is active — ${p.policy}` : `Payment received — ${p.amount}`),
  PAYMENT_FAILED: (p) => `Payment failed — ${p.policy}`,
  COVERAGE_CHANGED: (p) => `Your coverage changed — ${p.due} due`,
  CORRECTION: (p) => `Correction to your policy ${p.policy}`,
  CANCELLED: (p) => `Policy ${p.policy} cancelled`,
  REFUND: (p) => `Refund of ${p.amount} sent`,
};

function body(template: string, p: Record<string, string>): string {
  switch (template) {
    case "PAYMENT_RECEIPT": return `We received ${p.amount} for policy ${p.policy}.${p.bound ? " Your coverage is now bound." : ""}`;
    case "PAYMENT_FAILED": return `Your payment for policy ${p.policy} did not go through: ${p.reason}. You can try again from your portal.`;
    case "COVERAGE_CHANGED": return `Your broker added coverage to policy ${p.policy}. Amount due: ${p.due}.`;
    case "CORRECTION": return `Your broker corrected the start date of ${p.coverage} from ${p.from} to ${p.to}. Net change: ${p.delta}.`;
    case "CANCELLED": return `Policy ${p.policy} is cancelled effective ${p.date}. Return premium: ${p.returned}.`;
    case "REFUND": return `We refunded ${p.amount} to ${p.to}.`;
    default: return JSON.stringify(p);
  }
}

export async function queueEmail(tx: Tx, n: { policyId: string | null; template: string; to: string; payload: Record<string, unknown> }) {
  await tx`INSERT INTO notifications (policy_id, template, to_email, payload) VALUES (${n.policyId}, ${n.template}, ${n.to}, ${sql.json(n.payload as never)})`;
}

export async function drainOutbox() {
  const key = process.env.RESEND_API_KEY;
  if (!key || key === "re_...") return; // not configured: notifications stay PENDING and visible
  const resend = new Resend(key);
  const rows = await sql`SELECT * FROM notifications WHERE status IN ('PENDING', 'FAILED') AND attempts < 3 ORDER BY created_at LIMIT 20`;
  for (const n of rows) {
    const p = n.payload as Record<string, string>;
    const redirect = process.env.EMAIL_REDIRECT_TO || "delivered@resend.dev";
    const to = redirect.replace("@", `+${String(n.template).toLowerCase()}@`);
    try {
      const { data, error } = await resend.emails.send({
        from: process.env.EMAIL_FROM || "Corgi Trial <onboarding@resend.dev>",
        to,
        subject: SUBJECT[n.template]?.(p) ?? n.template,
        html: `<p style="color:#888">Intended recipient: ${n.to_email} (fictional; redirected for the trial)</p><p>${body(n.template, p)}</p>`,
      });
      if (error) throw new Error(error.message);
      await sql`UPDATE notifications SET status = 'SENT', resend_id = ${data!.id}, attempts = attempts + 1, sent_at = now() WHERE id = ${n.id}`;
      await logIntegration({ direction: "OUT", provider: "RESEND", operation: "emails.send", externalId: data!.id, policyId: n.policy_id, outcome: "OK", summary: { template: n.template, intended: n.to_email } });
    } catch (e) {
      await sql`UPDATE notifications SET status = 'FAILED', attempts = attempts + 1, last_error = ${String(e)} WHERE id = ${n.id}`;
      await logIntegration({ direction: "OUT", provider: "RESEND", operation: "emails.send", policyId: n.policy_id, outcome: "ERROR", summary: { template: n.template, error: String(e) } });
    }
  }
}
