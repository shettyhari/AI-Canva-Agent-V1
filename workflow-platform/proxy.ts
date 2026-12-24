import { NextResponse, type NextRequest } from "next/server";
import { authEnabled, safeEqual, sessionToken } from "./lib/secret";

// Simple shared-password login for an internal team.
// Webhook URLs stay public so outside services can call them.
export function proxy(req: NextRequest) {
  if (!authEnabled()) return NextResponse.next();
  const cookie = req.cookies.get("wf_session")?.value ?? "";
  if (cookie && safeEqual(cookie, sessionToken())) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/webhook|api/login|api/health|api/files|login|_next/static|_next/image|favicon.ico).*)"],
};
