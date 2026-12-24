import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { appOrigin, GOOGLE_SERVICES, googleApp, redirectUri } from "@/lib/google";

// Step 1 of "Connect Google": send the browser to Google's sign-in page.
export async function GET(req: Request) {
  const origin = appOrigin(req);
  const app = googleApp();
  if (!app) return NextResponse.redirect(`${origin}/credentials?gmail_error=${encodeURIComponent("Set up the Google OAuth app first (see the steps on this page).")}`);
  const wanted = (new URL(req.url).searchParams.get("services") ?? "gmail_read").split(",").filter((s) => GOOGLE_SERVICES[s]);
  const scopes = ["openid", "email", ...(wanted.length ? wanted : ["gmail_read"]).map((s) => GOOGLE_SERVICES[s].scope)];
  const state = crypto.randomBytes(24).toString("hex");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline", // gives a refresh token so workflows can run while you're away
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set("g_oauth_state", state, { httpOnly: true, sameSite: "lax", path: "/api/oauth/google", maxAge: 600 });
  return res;
}
