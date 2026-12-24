import { NextResponse } from "next/server";
import { createCredential, deleteCredential, getCredentialData, listCredentials } from "@/lib/db";
import { appOrigin, googleApp, redirectUri } from "@/lib/google";
import { safeEqual } from "@/lib/secret";

// Step 2 of "Connect Google": Google sends the browser back here with a one-time code.
export async function GET(req: Request) {
  const origin = appOrigin(req);
  const back = (q: string) => {
    const res = NextResponse.redirect(`${origin}/credentials?${q}`);
    res.cookies.delete({ name: "g_oauth_state", path: "/api/oauth/google" });
    return res;
  };
  const fail = (msg: string) => back(`gmail_error=${encodeURIComponent(msg)}`);

  const params = new URL(req.url).searchParams;
  if (params.get("error")) return fail(params.get("error") === "access_denied" ? "You cancelled the Google sign-in." : `Google said: ${params.get("error")}`);
  const state = params.get("state") ?? "";
  const expected = req.headers.get("cookie")?.match(/(?:^|;\s*)g_oauth_state=([^;]+)/)?.[1] ?? "";
  if (!state || !expected || !safeEqual(state, expected)) return fail("The sign-in link expired. Please click Connect Google again.");
  const app = googleApp();
  if (!app) return fail("Google OAuth app is not set up.");

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.get("code") ?? "",
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  const tokens: any = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) return fail(`Google sign-in failed: ${tokens.error_description || tokens.error || tokenRes.status}`);
  if (!tokens.refresh_token) return fail("Google did not return offline access. Remove this app at myaccount.google.com/permissions and connect again.");
  const info = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${tokens.access_token}` } })
    .then((r) => r.json())
    .catch(() => ({}));
  const email: string = info.email ?? "";
  if (!email) return fail("Could not read your Google email address.");
  const granted = String(tokens.scope ?? "").split(" ").map((s) => s.replace("https://www.googleapis.com/auth/", ""));
  const apps = granted.filter((s) => !["openid", "email", "userinfo.email"].includes(s) && !s.startsWith("https://"));
  if (!apps.length) return fail("No access was granted. Tick the boxes on Google's screen.");

  // Reconnecting the same address replaces the old connection.
  for (const c of listCredentials()) {
    if (["gmail", "google"].includes(c.type) && getCredentialData(c.id)?.data.email === email) deleteCredential(c.id);
  }
  createCredential(`Google – ${email}`, "google", { email, refreshToken: tokens.refresh_token, scopes: apps.join(" ") });
  return back(`gmail_connected=${encodeURIComponent(email)}`);
}
