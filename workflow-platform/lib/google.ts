import { getCredentialData, listCredentials } from "./db";

// "Connect Google" uses Google sign-in (OAuth 2.0); the user picks which services to allow.
// The Google OAuth app (client ID + secret) comes from env vars or a "Google OAuth app" connection.

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export { GOOGLE_SERVICES } from "./googleServices";

export interface GoogleApp {
  clientId: string;
  clientSecret: string;
  source: "env" | "connection";
}

export function googleApp(): GoogleApp | null {
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    return { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, source: "env" };
  }
  const c = listCredentials().find((x) => x.type === "googleApp");
  const data = c && getCredentialData(c.id)?.data;
  if (data?.clientId && data?.clientSecret) return { clientId: data.clientId.trim(), clientSecret: data.clientSecret.trim(), source: "connection" };
  return null;
}

/** Public address of this app, e.g. http://localhost:3000. Set APP_URL when running behind a proxy/domain. */
export function appOrigin(req: Request): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const url = new URL(req.url);
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  return `${proto}://${host}`;
}

export const redirectUri = (origin: string) => `${origin}/api/oauth/google/callback`;

const g = globalThis as unknown as { __gTokens?: Map<string, { token: string; exp: number }> };
const cache = (g.__gTokens ??= new Map());

/** Turn the stored refresh token into a short-lived access token (cached until it expires). */
export async function accessToken(refreshToken: string): Promise<string> {
  const hit = cache.get(refreshToken);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const app = googleApp();
  if (!app) throw new Error("Google sign-in is not set up. Add the Google OAuth app on the Connections page.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === "invalid_grant") {
      throw new Error("The Google connection has expired or was removed. Click 'Connect Google' on the Connections page again.");
    }
    throw new Error(`Google sign-in failed: ${data.error_description || data.error || res.status}`);
  }
  cache.set(refreshToken, { token: data.access_token, exp: Date.now() + (data.expires_in ?? 3600) * 1000 });
  return data.access_token;
}

/** Call the Gmail API for the connected account. */
export async function gmailApi(token: string, path: string): Promise<any> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message ?? res.statusText;
    if (res.status === 403 && /not been used|disabled/i.test(msg)) {
      throw new Error("The Gmail API is not enabled in your Google Cloud project. Enable it, wait a minute and try again.");
    }
    throw new Error(`Gmail API error ${res.status}: ${msg}`);
  }
  return data;
}
