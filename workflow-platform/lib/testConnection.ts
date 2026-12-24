import { getCredentialData } from "./db";
import { accessToken } from "./google";
import { grantedServices, GOOGLE_SERVICES } from "./googleServices";

// "Test" button on the Connections page: one cheap, read-only call per app
// (CallMeBot can only be tested by sending a message to your own WhatsApp).

export interface TestResult { ok: boolean; message: string }

async function get(url: string, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch {}
  return { status: res.status, body };
}

const errText = (b: any) =>
  typeof b === "string" ? b.slice(0, 200) : b?.error?.message ?? b?.message ?? b?.error_description ?? b?.description ?? (typeof b?.error === "string" ? b.error : JSON.stringify(b).slice(0, 200));

/** Turn an HTTP answer into ok / a readable failure. */
function check(app: string, r: { status: number; body: any }, okMsg: (b: any) => string): TestResult {
  if (r.status >= 200 && r.status < 300) return { ok: true, message: okMsg(r.body) };
  const hint = r.status === 401 || r.status === 403 ? " The key or token is wrong, expired, or missing permissions." : "";
  return { ok: false, message: `${app} said ${r.status}: ${errText(r.body)}.${hint}` };
}

export async function testConnection(id: string): Promise<TestResult> {
  const c = getCredentialData(id);
  if (!c) return { ok: false, message: "Connection not found." };
  const d = c.data as Record<string, string>;
  try {
    switch (c.type) {
      case "anthropic":
        return check("Anthropic", await get("https://api.anthropic.com/v1/models?limit=1", { "x-api-key": d.apiKey?.trim(), "anthropic-version": "2023-06-01" }),
          () => "Claude API key works.");
      case "openai":
        return check("OpenAI", await get("https://api.openai.com/v1/models", { authorization: `Bearer ${d.apiKey?.trim()}` }), () => "OpenAI API key works.");
      case "gemini":
        return check("Gemini", await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": d.apiKey?.trim() }),
          () => "Gemini API key works. (Image models also need billing on the AI Studio project.)");
      case "callmebot": {
        const url = "https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent(String(d.phone).replace(/[\s-]/g, "")) +
          "&text=" + encodeURIComponent("✅ Flowbase is connected to your WhatsApp.") + "&apikey=" + encodeURIComponent(d.apiKey);
        const r = await get(url);
        const body = String(r.body).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (r.status !== 200 || /apikey is invalid|error|not (allowed|registered)|you need/i.test(body)) {
          return { ok: false, message: `CallMeBot did not accept it: ${body.slice(0, 200)}` };
        }
        return { ok: true, message: "Test message sent. Check your WhatsApp." };
      }
      case "google":
      case "gmail": {
        const token = await accessToken(d.refreshToken);
        const info = await get("https://openidconnect.googleapis.com/v1/userinfo", { authorization: `Bearer ${token}` });
        const services = c.type === "gmail" ? ["gmail_read"] : grantedServices(d.scopes ?? "");
        return check("Google", info, (b) => `Signed in as ${b.email ?? d.email}. Allowed: ${services.map((s) => GOOGLE_SERVICES[s].label).join(", ") || "nothing"}.`);
      }
      case "googleApp":
        return /\.apps\.googleusercontent\.com$/.test(d.clientId?.trim() ?? "")
          ? { ok: true, message: "Looks right. Now use 'Sign in with Google' to connect an account." }
          : { ok: false, message: "The Client ID should end with .apps.googleusercontent.com." };
      case "imap": {
        const { ImapFlow } = await import("imapflow");
        const port = Number(d.port) || 993;
        const client = new ImapFlow({ host: d.host, port, secure: port === 993, auth: { user: d.user, pass: String(d.pass ?? "").replace(/\s+/g, "") }, logger: false });
        try {
          await client.connect();
          const box = await client.mailboxOpen("INBOX", { readOnly: true });
          return { ok: true, message: `Signed in. Inbox has ${box.exists} emails.` };
        } catch (e: any) {
          return { ok: false, message: `Could not sign in to ${d.host}: ${e?.responseText || e?.message}. Gmail needs an App Password, not your normal password.` };
        } finally {
          await client.logout().catch(() => {});
        }
      }
      case "smtp": {
        const nodemailer = await import("nodemailer");
        const port = Number(d.port) || 587;
        await nodemailer.createTransport({ host: d.host, port, secure: port === 465, auth: { user: d.user, pass: d.pass } }).verify();
        return { ok: true, message: "Mail server accepted the login." };
      }
      case "telegram":
        return check("Telegram", await get(`https://api.telegram.org/bot${d.botToken?.trim()}/getMe`), (b) => `Bot @${b.result?.username} is ready.`);
      case "slackBot": {
        const r = await get("https://slack.com/api/auth.test", { authorization: `Bearer ${d.botToken?.trim()}` });
        return r.body?.ok ? { ok: true, message: `Connected to ${r.body.team} as ${r.body.user}.` } : { ok: false, message: `Slack: ${r.body?.error ?? r.status}` };
      }
      case "discordWebhook":
        return check("Discord", await get(d.url?.trim()), (b) => `Webhook "${b.name}" is ready.`);
      case "github":
        return check("GitHub", await get("https://api.github.com/user", { authorization: `Bearer ${d.token?.trim()}`, "user-agent": "flowbase" }), (b) => `Signed in as ${b.login}.`);
      case "notion":
        return check("Notion", await get("https://api.notion.com/v1/users/me", { authorization: `Bearer ${d.token?.trim()}`, "notion-version": "2022-06-28" }), (b) => `Integration "${b.name ?? "Notion"}" works. Remember to share your databases with it.`);
      case "airtable":
        return check("Airtable", await get("https://api.airtable.com/v0/meta/whoami", { authorization: `Bearer ${d.token?.trim()}` }), () => "Airtable token works.");
      case "hubspot":
        return check("HubSpot", await get("https://api.hubapi.com/crm/v3/objects/contacts?limit=1", { authorization: `Bearer ${d.token?.trim()}` }), () => "HubSpot token works.");
      case "stripe":
        return check("Stripe", await get("https://api.stripe.com/v1/balance", { authorization: `Bearer ${d.secretKey?.trim()}` }),
          (b) => `Stripe key works (${b.livemode ? "live" : "test"} mode).`);
      case "trello":
        return check("Trello", await get(`https://api.trello.com/1/members/me?key=${encodeURIComponent(d.key)}&token=${encodeURIComponent(d.token)}`), (b) => `Signed in as ${b.username}.`);
      case "twilio":
        return check("Twilio", await get(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(d.accountSid)}.json`, {
          authorization: "Basic " + Buffer.from(`${d.accountSid}:${d.authToken}`).toString("base64"),
        }), (b) => `Twilio account "${b.friendly_name}" works.`);
      case "whatsappCloud":
        return check("WhatsApp", await get(`https://graph.facebook.com/${d.apiVersion || "v24.0"}/${encodeURIComponent(d.phoneNumberId)}`, { authorization: `Bearer ${d.accessToken?.trim()}` }),
          (b) => `Sending from ${b.display_phone_number ?? "your number"} (${b.verified_name ?? "WhatsApp Business"}).`);
      default:
        return { ok: true, message: "This connection can't be checked on its own. It will be tested the first time a workflow uses it." };
    }
  } catch (e: any) {
    return { ok: false, message: e?.message ?? String(e) };
  }
}
