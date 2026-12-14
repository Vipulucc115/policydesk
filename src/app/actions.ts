"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertPolicyAccess, login, logout, requireBroker, requirePolicyholder } from "@/server/auth";
import * as core from "@/server/core";
import { drainOutbox } from "@/integrations/email";

const back = (path: string, err: unknown): never => {
  const msg = err instanceof core.UserError || err instanceof z.ZodError ? (err instanceof z.ZodError ? err.issues[0].message : err.message) : null;
  if (!msg) throw err;
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`);
};

export async function loginAction(form: FormData) {
  const err = await login(String(form.get("email")), String(form.get("password")));
  if (err) redirect(`/login?error=${encodeURIComponent(err)}`);
  redirect(String(form.get("email")).endsWith("@broker.test") ? "/broker" : "/portal");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

const customerSchema = z.object({
  legalName: z.string().min(2, "Business name needs at least 2 characters"),
  contactName: z.string().min(1, "Contact name is required"),
  email: z.string().email("Enter a valid email"),
  street: z.string().min(1, "Street is required"),
  city: z.string().min(1, "City is required"),
  state: z.string().length(2),
  zip: z.string().regex(/^\d{5}$/, "ZIP must be 5 digits"),
  industry: z.string(),
});

export async function createCustomerAction(form: FormData) {
  await requireBroker();
  let id = "";
  try {
    id = await core.createCustomer(customerSchema.parse(Object.fromEntries(form)), process.env.SEED_DEMO_PASSWORD || "PolicyDeskDemo!2026");
  } catch (e) {
    back("/broker/customers/new", e);
  }
  redirect(`/broker/policies/new?customer=${id}&created=1`);
}

export async function issueQuoteAction(form: FormData) {
  const s = await requireBroker();
  const customerId = String(form.get("customerId"));
  let id = "";
  try {
    id = await core.issueQuote({
      customerId,
      start: String(form.get("start")),
      addons: form.getAll("addons").map(String),
      noKnownLoss: form.get("noKnownLoss") === "on",
      actor: { type: "USER", userId: s.userId },
    });
  } catch (e) {
    back(`/broker/policies/new?customer=${customerId}`, e);
  }
  redirect(`/broker/policies/${id}`);
}

export async function payAction(form: FormData) {
  const s = await requirePolicyholder();
  const policyId = String(form.get("policyId"));
  await assertPolicyAccess(s, policyId);
  let url = "";
  try {
    url = await core.startCheckout(policyId, { type: "USER", userId: s.userId });
  } catch (e) {
    back(`/portal/policies/${policyId}`, e);
  }
  redirect(url);
}

export async function addCoverageAction(form: FormData) {
  const s = await requireBroker();
  const policyId = String(form.get("policyId"));
  try {
    await core.addCoverage({ policyId, codes: form.getAll("codes").map(String), effective: String(form.get("effective")), noKnownLoss: form.get("noKnownLoss") === "on", actor: { type: "USER", userId: s.userId }, requestId: String(form.get("requestId")) });
  } catch (e) {
    back(`/broker/policies/${policyId}?panel=add`, e);
  }
  await drainOutbox().catch(() => {});
  revalidatePath(`/broker/policies/${policyId}`);
  redirect(`/broker/policies/${policyId}?tab=statement`);
}

export async function correctAction(form: FormData) {
  const s = await requireBroker();
  const policyId = String(form.get("policyId"));
  const lineId = String(form.get("lineId"));
  const newDate = String(form.get("newDate"));
  try {
    await core.correctEffectiveDate({ policyId, lineId, newDate, confirmed: form.get("confirmed") === "on", reason: String(form.get("reason") ?? ""), expectedDelta: Number(form.get("expectedDelta")), actor: { type: "USER", userId: s.userId }, requestId: String(form.get("requestId")) });
  } catch (e) {
    back(`/broker/policies/${policyId}?panel=correct&line=${lineId}&date=${newDate}`, e);
  }
  await drainOutbox().catch(() => {});
  redirect(`/broker/policies/${policyId}?tab=statement`);
}

export async function cancelAction(form: FormData) {
  const s = await requireBroker();
  const policyId = String(form.get("policyId"));
  const date = String(form.get("cancelDate"));
  try {
    await core.cancelPolicy({ policyId, cancelDate: date, reason: String(form.get("reason")), expectedReturn: Number(form.get("expectedReturn")), actor: { type: "USER", userId: s.userId }, requestId: String(form.get("requestId")) });
  } catch (e) {
    back(`/broker/policies/${policyId}?panel=cancel&date=${date}`, e);
  }
  await drainOutbox().catch(() => {});
  redirect(`/broker/policies/${policyId}?tab=statement`);
}

export async function retryRefundAction(form: FormData) {
  await requireBroker();
  const policyId = String(form.get("policyId"));
  await core.retryRefunds(policyId);
  redirect(`/broker/policies/${policyId}?tab=payments`);
}

export async function drainOutboxAction() {
  await requireBroker();
  await drainOutbox();
  redirect("/broker/integrations");
}
