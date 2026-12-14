import "server-only";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { sql } from "@/db/client";
import { COOKIE, signSession, verifySession, type Session } from "./session";

export async function currentSession(): Promise<Session | null> {
  return verifySession((await cookies()).get(COOKIE)?.value);
}

export async function requireBroker(): Promise<Session> {
  const s = await currentSession();
  if (s?.role !== "BROKER") redirect("/login");
  return s;
}

export async function requirePolicyholder(): Promise<Session & { customerId: string }> {
  const s = await currentSession();
  if (s?.role !== "POLICYHOLDER" || !s.customerId) redirect("/login");
  return s as Session & { customerId: string };
}

/** Policyholders only ever see their own customer's policies; others 404. */
export async function assertPolicyAccess(s: Session, policyId: string) {
  if (s.role === "BROKER") return;
  const [p] = await sql`SELECT 1 FROM policies WHERE id = ${policyId} AND customer_id = ${s.customerId}`;
  if (!p) notFound();
}

export async function login(email: string, password: string): Promise<string | null> {
  const [u] = await sql`SELECT id, role, customer_id, name, password_hash FROM users WHERE email = ${email.trim().toLowerCase()}`;
  if (!u?.password_hash || !(await bcrypt.compare(password, u.password_hash))) return "Email or password is incorrect.";
  const token = await signSession({ userId: u.id, role: u.role, customerId: u.customer_id, name: u.name });
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 8 * 3600 });
  return null;
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}
