import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verifySession } from "./server/session";

// Layer 1 of authorization (TECH_SPEC T6 A2). Every server action checks again.
export async function middleware(req: NextRequest) {
  const s = await verifySession(req.cookies.get(COOKIE)?.value);
  const path = req.nextUrl.pathname;
  const need = path.startsWith("/broker") ? "BROKER" : path.startsWith("/portal") ? "POLICYHOLDER" : null;
  if (need && s?.role !== need) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = { matcher: ["/broker/:path*", "/portal/:path*"] };
