import { SignJWT, jwtVerify } from "jose";

export type Session = { userId: string; role: "BROKER" | "POLICYHOLDER"; customerId: string | null; name: string };

export const COOKIE = "policydesk_session";
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET ?? "dev-secret-dev-secret-dev-secret!!");

export async function signSession(s: Session) {
  return new SignJWT(s).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("8h").sign(key());
}

export async function verifySession(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload as unknown as Session;
  } catch {
    return null;
  }
}
