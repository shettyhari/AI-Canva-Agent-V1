// What each app module does: calls the app's official REST API with the connection's key.
import type { ExecCtx, Executor } from "../engine/runner";
import { linksArePublic, loadImage } from "../files";
import { accessToken } from "../google";
import type { Item } from "../types";

type P = Record<string, any>;

/** Run once per input item; collect what each run returns. */
function perItem(fn: (ctx: ExecCtx, p: P, item: Item) => Promise<Item | Item[]>): Executor {
  return async (ctx) => {
    const out: Item[] = [];
    const items = ctx.items.length ? ctx.items : [{}];
    for (let i = 0; i < items.length; i++) {
      const r = await fn(ctx, ctx.params(i), items[i]);
      Array.isArray(r) ? out.push(...r) : out.push(r);
    }
    return { main: out };
  };
}

function conn(ctx: ExecCtx, p: P, app: string): Record<string, any> {
  const c = ctx.credential(p.credential);
  if (!c) throw new Error(`Select your ${app} connection in this module (add it on the Connections page first).`);
  return c.data;
}

const need = (v: unknown, label: string) => {
  if (v === undefined || v === null || String(v).trim() === "") throw new Error(`'${label}' is empty.`);
  return String(v).trim();
};

function errorMessage(data: any): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  return (
    data.error?.message || data.error_description || data.description || data.message ||
    (typeof data.error === "string" ? data.error : undefined) || data.errors?.[0]?.message || data.errors?.[0]?.detail
  );
}

/** HTTP call with JSON in/out and a readable error. */
async function call(app: string, url: string, init: RequestInit & { json?: unknown; form?: Record<string, string> } = {}): Promise<any> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  let body = init.body;
  if (init.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(init.json); }
  if (init.form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(init.form).toString(); }
  const res = await fetch(url, { ...init, headers, body, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let data: any = text;
  try { data = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(`${app} error ${res.status}: ${errorMessage(data) ?? String(text).slice(0, 300)}`);
  return data;
}

function split(text: string, size: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if (cur && (cur + "\n" + line).length > size) { out.push(cur); cur = ""; }
    cur = cur ? `${cur}\n${line}` : line;
    while (cur.length > size) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Some apps fetch the picture themselves, so they need a link that works from the internet. */
function publicLink(app: string, url: string): string {
  const u = need(url, "Image");
  if (/\/\/(localhost|127\.0\.0\.1)[:/]/.test(u) ||(!linksArePublic() && u.includes("/api/files/"))) {
    throw new Error(`${app} has to download the image from the internet, but this link only works on this computer (${u.slice(0, 60)}…). Use the deployed app with APP_URL set, or send the image with Telegram, Discord, Email or Google Drive, which upload it.`);
  }
  return u;
}

const fileName = (mime: string, base = "image") => `${base}.${mime.split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") ?? "png"}`;

const oneLine = (s: unknown) => String(s ?? "").replace(/[\r\n]+/g, " ").trim(); // blocks header injection

// ======================= Google =======================

const SCOPE_NAMES: Record<string, string> = {
  "gmail.send": "Gmail send", spreadsheets: "Google Sheets", "calendar.events": "Google Calendar", "drive.file": "Google Drive",
};

async function googleToken(ctx: ExecCtx, p: P, scope: string): Promise<string> {
  const c = conn(ctx, p, "Google");
  if (c.scopes && !String(c.scopes).includes(scope)) {
    throw new Error(`This Google connection doesn't include ${SCOPE_NAMES[scope] ?? scope}. Click 'Connect Google' again and tick it.`);
  }
  return accessToken(c.refreshToken);
}

const gHeaders = (token: string) => ({ authorization: `Bearer ${token}` });

function sheetId(v: string) {
  return need(v, "Spreadsheet").match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] ?? v.trim();
}
const a1 = (sheet: string, range = "") => encodeURIComponent(`'${(sheet || "Sheet1").replace(/'/g, "''")}'${range ? "!" + range : ""}`);

const gmailSend = perItem(async (ctx, p) => {
  const token = await googleToken(ctx, p, "gmail.send");
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
  const lines = [
    `To: ${oneLine(need(p.to, "To"))}`,
    ...(p.cc ? [`Cc: ${oneLine(p.cc)}`] : []),
    `Subject: =?UTF-8?B?${b64(oneLine(p.subject))}?=`,
    "MIME-Version: 1.0",
    `Content-Type: ${p.html ? "text/html" : "text/plain"}; charset="UTF-8"`,
    "Content-Transfer-Encoding: base64",
    "",
    b64(String(p.body ?? "")),
  ];
  const raw = Buffer.from(lines.join("\r\n")).toString("base64url");
  const r = await call("Gmail", "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: gHeaders(token), json: { raw } });
  return { sent: true, id: r.id, threadId: r.threadId, to: p.to };
});

const sheets = perItem(async (ctx, p) => {
  const token = await googleToken(ctx, p, "spreadsheets");
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId(p.spreadsheet)}/values`;
  if (p.operation === "read") {
    const r = await call("Google Sheets", `${base}/${a1(p.sheet)}`, { headers: gHeaders(token) });
    const [header = [], ...rows] = (r.values ?? []) as string[][];
    return rows.slice(0, Math.max(1, Number(p.limit) || 100)).map((row, i) => ({
      _row: i + 2,
      ...Object.fromEntries(header.map((h, c) => [h || `Column ${c + 1}`, row[c] ?? ""])),
    }));
  }
  const row = p.row && typeof p.row === "object" && !Array.isArray(p.row) ? (p.row as Record<string, any>) : null;
  if (!row) throw new Error("'Row' must be a JSON object of column name → value.");
  const head = await call("Google Sheets", `${base}/${a1(p.sheet, "1:1")}`, { headers: gHeaders(token) });
  let header: string[] = head.values?.[0] ?? [];
  const missing = Object.keys(row).filter((k) => !header.includes(k));
  if (missing.length) {
    header = [...header, ...missing];
    await call("Google Sheets", `${base}/${a1(p.sheet, "A1")}?valueInputOption=RAW`, { method: "PUT", headers: gHeaders(token), json: { values: [header] } });
    ctx.log(`Added column(s) to the header row: ${missing.join(", ")}`);
  }
  const values = header.map((h) => {
    const v = row[h];
    return v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : v;
  });
  const r = await call("Google Sheets", `${base}/${a1(p.sheet, "A1")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST", headers: gHeaders(token), json: { values: [values] },
  });
  return { added: true, range: r.updates?.updatedRange, row };
});

const calendar = perItem(async (ctx, p) => {
  const token = await googleToken(ctx, p, "calendar.events");
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(p.calendarId || "primary")}/events`;
  if (p.operation === "create") {
    const when = (v: string, label: string) => (/^\d{4}-\d{2}-\d{2}$/.test(need(v, label)) ? { date: v } : { dateTime: new Date(v).toISOString() });
    const attendees = String(p.attendees ?? "").split(",").map((s) => s.trim()).filter(Boolean).map((email) => ({ email }));
    const r = await call("Google Calendar", `${base}${attendees.length ? "?sendUpdates=all" : ""}`, {
      method: "POST",
      headers: gHeaders(token),
      json: { summary: need(p.summary, "Title"), description: p.description || undefined, start: when(p.start, "Start"), end: when(p.end, "End"), attendees },
    });
    return { created: true, id: r.id, link: r.htmlLink, summary: r.summary, start: r.start?.dateTime ?? r.start?.date };
  }
  const now = new Date();
  const until = new Date(now.getTime() + Math.max(1, Number(p.days) || 1) * 86_400_000);
  const q = new URLSearchParams({ timeMin: now.toISOString(), timeMax: until.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  const r = await call("Google Calendar", `${base}?${q}`, { headers: gHeaders(token) });
  return (r.items ?? []).map((e: any) => ({
    id: e.id,
    summary: e.summary ?? "(no title)",
    start: e.start?.dateTime ?? e.start?.date,
    end: e.end?.dateTime ?? e.end?.date,
    location: e.location ?? "",
    description: e.description ?? "",
    attendees: (e.attendees ?? []).map((a: any) => a.email),
    meetLink: e.hangoutLink ?? "",
    link: e.htmlLink,
  }));
});

const drive = perItem(async (ctx, p) => {
  const token = await googleToken(ctx, p, "drive.file");
  if (p.mimeType === "fromLink") {
    const f = await loadImage(need(p.fileUrl, "File link"));
    const boundary = "flowbase" + Math.random().toString(36).slice(2);
    const meta = { name: need(p.name, "File name"), ...(p.folderId ? { parents: [String(p.folderId).trim()] } : {}) };
    const body = Buffer.concat([
      Buffer.from(`--${boundary}
Content-Type: application/json; charset=UTF-8

${JSON.stringify(meta)}
--${boundary}
Content-Type: ${f.mimeType}

`),
      f.buf,
      Buffer.from(`
--${boundary}--`),
    ]);
    const r = await call("Google Drive", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {
      method: "POST",
      headers: { ...gHeaders(token), "content-type": `multipart/related; boundary=${boundary}` },
      body,
    });
    return { created: true, id: r.id, name: r.name, link: r.webViewLink };
  }
  const toDoc = p.mimeType === "application/vnd.google-apps.document";
  const meta = { name: need(p.name, "File name"), mimeType: p.mimeType, ...(p.folderId ? { parents: [String(p.folderId).trim()] } : {}) };
  const boundary = "flowbase" + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${toDoc ? "text/plain" : p.mimeType}; charset=UTF-8\r\n\r\n${String(p.content ?? "")}\r\n--${boundary}--`;
  const r = await call("Google Drive", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {
    method: "POST",
    headers: { ...gHeaders(token), "content-type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return { created: true, id: r.id, name: r.name, link: r.webViewLink };
});

// ======================= Messaging =======================

const whatsappCloud = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "WhatsApp Business");
  const url = `https://graph.facebook.com/${c.apiVersion || "v24.0"}/${need(c.phoneNumberId, "Phone number ID")}/messages`;
  const to = need(p.to, "To").replace(/[^\d]/g, "");
  const headers = { authorization: `Bearer ${c.accessToken}` };
  if (p.operation === "template") {
    const vars: any[] = Array.isArray(p.variables) ? p.variables : [];
    const r = await call("WhatsApp", url, {
      method: "POST", headers,
      json: {
        messaging_product: "whatsapp", to, type: "template",
        template: {
          name: need(p.template, "Template name"),
          language: { code: p.language || "en_US" },
          ...(vars.length ? { components: [{ type: "body", parameters: vars.map((v) => ({ type: "text", text: String(v) })) }] } : {}),
        },
      },
    });
    return { sent: true, to, messageId: r.messages?.[0]?.id };
  }
  if (p.operation === "image") {
    const r = await call("WhatsApp", url, {
      method: "POST", headers,
      json: { messaging_product: "whatsapp", to, type: "image", image: { link: publicLink("WhatsApp", p.imageUrl), ...(p.caption ? { caption: String(p.caption).slice(0, 1024) } : {}) } },
    });
    return { sent: true, to, messageId: r.messages?.[0]?.id };
  }
  const ids: string[] = [];
  for (const part of split(need(p.text, "Message"), 4000)) {
    const r = await call("WhatsApp", url, { method: "POST", headers, json: { messaging_product: "whatsapp", to, type: "text", text: { body: part, preview_url: false } } });
    ids.push(r.messages?.[0]?.id);
  }
  return { sent: true, to, messageIds: ids };
});

const telegram = perItem(async (ctx, p, item) => {
  const c = conn(ctx, p, "Telegram bot");
  const ids: number[] = [];
  let text = String(p.text ?? "");
  // Empty fields: use what the step before produced (an AI answer, a Reply, a design).
  if (!text.trim()) {
    const guess = [item?.reply, item?.text, item?.caption, item?.message].find((v) => typeof v === "string" && v.trim());
    if (guess) { text = guess; ctx.log("Message was empty, so the previous step's text was sent."); }
  }
  let imageField: unknown = p.imageUrl;
  if (!String(imageField ?? "").trim() || (Array.isArray(imageField) && !imageField.length)) {
    const guess = Array.isArray(item?.images) && item.images.length ? item.images : typeof item?.imageUrl === "string" && item.imageUrl ? item.imageUrl : "";
    if (guess) { imageField = guess; ctx.log("Image(s) was empty, so the previous step's images were sent."); }
  }
  // One link, several separated by commas / spaces, or a list such as {{ $json.images }}.
  const links = (Array.isArray(imageField) ? imageField : String(imageField ?? "").split(/[\s,]+/)).map((s: unknown) => String(s ?? "").trim()).filter(Boolean);
  if (links.length) {
    const chatId = need(p.chatId, "Chat ID");
    const files = await Promise.all(links.map((l: string) => loadImage(l)));
    const short = text.trim() && text.length <= 1024; // Telegram captions are limited to 1024 characters
    for (let start = 0; start < files.length; start += 10) {
      const group = files.slice(start, start + 10); // an album holds at most 10 pictures
      const form = new FormData();
      form.append("chat_id", chatId);
      const withCaption = start === 0 && short;
      if (group.length === 1) {
        form.append("photo", new Blob([new Uint8Array(group[0].buf)], { type: group[0].mimeType }), fileName(group[0].mimeType));
        if (withCaption) { form.append("caption", text); if (p.format) form.append("parse_mode", p.format); }
      } else {
        const media = group.map((f, i) => ({
          type: "photo",
          media: `attach://file${i}`,
          ...(withCaption && i === 0 ? { caption: text, ...(p.format ? { parse_mode: p.format } : {}) } : {}),
        }));
        form.append("media", JSON.stringify(media));
        group.forEach((f, i) => form.append(`file${i}`, new Blob([new Uint8Array(f.buf)], { type: f.mimeType }), fileName(f.mimeType, `image${start + i + 1}`)));
      }
      const r = await call("Telegram", `https://api.telegram.org/bot${c.botToken}/${group.length === 1 ? "sendPhoto" : "sendMediaGroup"}`, { method: "POST", body: form });
      for (const m of Array.isArray(r.result) ? r.result : [r.result]) ids.push(m?.message_id);
    }
    if (short || !text.trim()) return { sent: true, chatId: p.chatId, images: files.length, messageIds: ids };
  }
  if (!text.trim()) {
    throw new Error("'Message' is empty. Check the expression in Message: after a Reply step use {{ $json.reply }}, after an AI step {{ $json.text }}.");
  }
  for (const part of split(text, 4000)) {
    const r = await call("Telegram", `https://api.telegram.org/bot${c.botToken}/sendMessage`, {
      method: "POST",
      json: { chat_id: need(p.chatId, "Chat ID"), text: part, ...(p.format ? { parse_mode: p.format } : {}) },
    });
    ids.push(r.result?.message_id);
  }
  return { sent: true, chatId: p.chatId, messageIds: ids };
});

const slack = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Slack bot");
  const r = await call("Slack", "https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: { authorization: `Bearer ${c.botToken}` },
    json: String(p.imageUrl ?? "").trim()
      ? {
          channel: need(p.channel, "Channel"),
          text: String(p.text ?? "").trim() || "Image",
          blocks: [
            ...(String(p.text ?? "").trim() ? [{ type: "section", text: { type: "mrkdwn", text: String(p.text).slice(0, 3000) } }] : []),
            { type: "image", image_url: publicLink("Slack", p.imageUrl), alt_text: String(p.text ?? "image").slice(0, 200) || "image" },
          ],
        }
      : { channel: need(p.channel, "Channel"), text: need(p.text, "Message") },
  });
  if (!r.ok) {
    const hints: Record<string, string> = { not_in_channel: " Invite the bot: type /invite @yourbot in the channel.", channel_not_found: " Check the channel name.", invalid_auth: " The bot token is wrong." };
    throw new Error(`Slack: ${r.error}.${hints[r.error] ?? ""}`);
  }
  return { sent: true, channel: r.channel, ts: r.ts };
});

const discord = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Discord webhook");
  const hook = `${c.url}${c.url.includes("?") ? "&" : "?"}wait=true`;
  if (String(p.imageUrl ?? "").trim()) {
    const f = await loadImage(p.imageUrl);
    const form = new FormData();
    form.append("payload_json", JSON.stringify({ content: String(p.content ?? "").slice(0, 1900), ...(p.username ? { username: p.username } : {}) }));
    form.append("files[0]", new Blob([new Uint8Array(f.buf)], { type: f.mimeType }), fileName(f.mimeType));
    await call("Discord", hook, { method: "POST", body: form });
    return { sent: true, withImage: true };
  }
  for (const part of split(need(p.content, "Message"), 1900)) {
    await call("Discord", `${c.url}${c.url.includes("?") ? "&" : "?"}wait=true`, { method: "POST", json: { content: part, ...(p.username ? { username: p.username } : {}) } });
  }
  return { sent: true };
});

const teams = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Teams webhook");
  const body = [
    ...(p.title ? [{ type: "TextBlock", text: p.title, weight: "Bolder", size: "Medium", wrap: true }] : []),
    { type: "TextBlock", text: need(p.text, "Message"), wrap: true },
  ];
  await call("Microsoft Teams", c.url, {
    method: "POST",
    json: {
      type: "message",
      attachments: [{
        contentType: "application/vnd.microsoft.card.adaptive",
        content: { $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", body },
      }],
    },
  });
  return { sent: true };
});

const twilio = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Twilio");
  const to = need(p.to, "To").replace(/\s/g, "");
  let from = need(c.from, "From number (in the Twilio connection)").replace(/\s/g, "");
  if (to.startsWith("whatsapp:") && !from.startsWith("whatsapp:")) from = `whatsapp:${from}`;
  const r = await call("Twilio", `https://api.twilio.com/2010-04-01/Accounts/${c.accountSid}/Messages.json`, {
    method: "POST",
    headers: { authorization: "Basic " + Buffer.from(`${c.accountSid}:${c.authToken}`).toString("base64") },
    form: { To: to, From: from, Body: need(p.body, "Message") },
  });
  return { sent: true, sid: r.sid, status: r.status, to };
});

// ======================= Business apps =======================

const NOTION_VERSION = "2022-06-28";
const notionId = (v: string) => {
  const hex = need(v, "Database ID").replace(/-/g, "").match(/[0-9a-f]{32}/i)?.[0];
  if (!hex) throw new Error("Database ID not found. Paste the database URL or its 32-character ID.");
  return hex;
};

function notionValue(type: string, v: any): any {
  const text = (s: any) => [{ type: "text", text: { content: String(s ?? "").slice(0, 2000) } }];
  switch (type) {
    case "title": return { title: text(v) };
    case "rich_text": return { rich_text: text(v) };
    case "number": return { number: v === "" || v == null ? null : Number(v) };
    case "select": return { select: v ? { name: String(v) } : null };
    case "status": return { status: { name: String(v) } };
    case "multi_select": return { multi_select: (Array.isArray(v) ? v : String(v).split(",")).map((s) => ({ name: String(s).trim() })).filter((s) => s.name) };
    case "date": return { date: v ? { start: String(v) } : null };
    case "checkbox": return { checkbox: v === true || v === "true" };
    case "url": return { url: v ? String(v) : null };
    case "email": return { email: v ? String(v) : null };
    case "phone_number": return { phone_number: v ? String(v) : null };
    default: throw new Error(`Notion column type "${type}" can't be set from a simple value; pass the full Notion JSON for it.`);
  }
}

function notionPlain(prop: any): any {
  const t = prop?.type;
  const v = prop?.[t];
  switch (t) {
    case "title": case "rich_text": return (v ?? []).map((x: any) => x.plain_text).join("");
    case "select": case "status": return v?.name ?? "";
    case "multi_select": return (v ?? []).map((x: any) => x.name);
    case "date": return v?.start ?? "";
    case "people": return (v ?? []).map((x: any) => x.name ?? x.id);
    case "formula": return v?.[v?.type];
    case "relation": return (v ?? []).map((x: any) => x.id);
    case "rollup": return v?.[v?.type];
    default: return v;
  }
}

const notion = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Notion");
  const headers = { authorization: `Bearer ${c.token}`, "Notion-Version": NOTION_VERSION };
  const id = notionId(p.databaseId);
  if (p.operation === "query") {
    const filter = p.filter && Object.keys(p.filter).length ? { filter: p.filter } : {};
    const r = await call("Notion", `https://api.notion.com/v1/databases/${id}/query`, {
      method: "POST", headers, json: { ...filter, page_size: Math.min(100, Math.max(1, Number(p.limit) || 50)) },
    });
    return (r.results ?? []).map((pg: any) => ({
      id: pg.id, url: pg.url, ...Object.fromEntries(Object.entries(pg.properties ?? {}).map(([k, v]) => [k, notionPlain(v)])),
    }));
  }
  const db = await call("Notion", `https://api.notion.com/v1/databases/${id}`, { headers });
  const schema: Record<string, any> = db.properties ?? {};
  const titleKey = p.titleProperty && schema[p.titleProperty] ? p.titleProperty : Object.keys(schema).find((k) => schema[k].type === "title")!;
  const properties: Record<string, any> = { [titleKey]: notionValue("title", p.title) };
  for (const [k, v] of Object.entries((p.properties ?? {}) as Record<string, any>)) {
    if (!schema[k]) throw new Error(`The database has no column named "${k}".`);
    properties[k] = v && typeof v === "object" && !Array.isArray(v) ? v : notionValue(schema[k].type, v);
  }
  const children = String(p.content ?? "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean).slice(0, 100).map((para) => ({
    object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: para.slice(0, 2000) } }] },
  }));
  const r = await call("Notion", "https://api.notion.com/v1/pages", {
    method: "POST", headers, json: { parent: { database_id: id }, properties, ...(children.length ? { children } : {}) },
  });
  return { created: true, id: r.id, url: r.url };
});

const airtable = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Airtable");
  const headers = { authorization: `Bearer ${c.token}` };
  const base = `https://api.airtable.com/v0/${need(p.baseId, "Base ID")}/${encodeURIComponent(need(p.table, "Table"))}`;
  const flat = (r: any) => ({ id: r.id, ...r.fields, _createdTime: r.createdTime });
  if (p.operation === "create") return flat(await call("Airtable", base, { method: "POST", headers, json: { fields: p.fields, typecast: true } }));
  if (p.operation === "update") {
    return flat(await call("Airtable", `${base}/${need(p.recordId, "Record ID")}`, { method: "PATCH", headers, json: { fields: p.fields, typecast: true } }));
  }
  const max = Math.max(1, Number(p.limit) || 100);
  const out: Item[] = [];
  let offset = "";
  do {
    const q = new URLSearchParams({ pageSize: String(Math.min(100, max)), maxRecords: String(max), ...(p.formula ? { filterByFormula: p.formula } : {}), ...(offset ? { offset } : {}) });
    const r = await call("Airtable", `${base}?${q}`, { headers });
    out.push(...(r.records ?? []).map(flat));
    offset = r.offset ?? "";
  } while (offset && out.length < max);
  return out.slice(0, max);
});

const hubspot = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "HubSpot");
  const headers = { authorization: `Bearer ${c.token}` };
  const api = "https://api.hubapi.com/crm/v3/objects";
  const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, String(v)]));
  const extra = p.extra && typeof p.extra === "object" ? p.extra : {};
  if (p.operation === "getContact") {
    const email = need(p.email, "Email");
    try {
      const r = await call("HubSpot", `${api}/contacts/${encodeURIComponent(email)}?idProperty=email&properties=email,firstname,lastname,phone,company,lifecyclestage`, { headers });
      return { found: true, id: r.id, ...r.properties };
    } catch (e: any) {
      if (/ 404:/.test(e.message)) return { found: false, email };
      throw e;
    }
  }
  if (p.operation === "createDeal") {
    const r = await call("HubSpot", `${api}/deals`, {
      method: "POST", headers,
      json: { properties: clean({ dealname: need(p.dealname, "Deal name"), amount: p.amount, dealstage: p.dealstage, pipeline: "default", ...extra }) },
    });
    return { created: true, id: r.id, ...r.properties };
  }
  const email = need(p.email, "Email");
  const r = await call("HubSpot", `${api}/contacts/batch/upsert`, {
    method: "POST", headers,
    json: { inputs: [{ idProperty: "email", id: email, properties: clean({ email, firstname: p.firstname, lastname: p.lastname, phone: p.phone, company: p.company, ...extra }) }] },
  });
  const res = r.results?.[0] ?? {};
  return { saved: true, id: res.id, new: res.new, ...res.properties };
});

const trello = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Trello");
  const q = new URLSearchParams({ key: c.key, token: c.token });
  const r = await call("Trello", `https://api.trello.com/1/cards?${q}`, {
    method: "POST",
    json: { idList: need(p.listId, "List ID"), name: need(p.name, "Card title"), desc: p.desc || "", ...(p.due ? { due: new Date(p.due).toISOString() } : {}) },
  });
  return { created: true, id: r.id, url: r.shortUrl, name: r.name };
});

const stripe = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "Stripe");
  const headers = { authorization: `Bearer ${c.secretKey}` };
  const api = "https://api.stripe.com/v1";
  if (p.operation === "payments") {
    const r = await call("Stripe", `${api}/payment_intents?limit=${Math.min(100, Math.max(1, Number(p.limit) || 10))}`, { headers });
    return (r.data ?? []).map((pi: any) => ({
      id: pi.id, amount: pi.amount / 100, currency: pi.currency?.toUpperCase(), status: pi.status,
      customer: pi.customer, description: pi.description ?? "", created: new Date(pi.created * 1000).toISOString(),
    }));
  }
  const email = need(p.email, "Email");
  if (p.operation === "createCustomer") {
    const r = await call("Stripe", `${api}/customers`, { method: "POST", headers, form: { email, ...(p.name ? { name: p.name } : {}) } });
    return { created: true, id: r.id, email: r.email, name: r.name };
  }
  const r = await call("Stripe", `${api}/customers?${new URLSearchParams({ email, limit: "1" })}`, { headers });
  const cu = r.data?.[0];
  return cu ? { found: true, id: cu.id, email: cu.email, name: cu.name, created: new Date(cu.created * 1000).toISOString() } : { found: false, email };
});

const github = perItem(async (ctx, p) => {
  const c = conn(ctx, p, "GitHub");
  const headers = {
    authorization: `Bearer ${c.token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "flowbase",
  };
  const repo = need(p.repo, "Repository").replace(/^https?:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "");
  if (p.operation === "listIssues") {
    const r = await call("GitHub", `https://api.github.com/repos/${repo}/issues?state=open&per_page=${Math.min(100, Math.max(1, Number(p.limit) || 30))}`, { headers });
    return r.filter((i: any) => !i.pull_request).map((i: any) => ({
      number: i.number, title: i.title, url: i.html_url, author: i.user?.login, labels: i.labels.map((l: any) => l.name), created: i.created_at,
    }));
  }
  const labels = String(p.labels ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const r = await call("GitHub", `https://api.github.com/repos/${repo}/issues`, {
    method: "POST", headers, json: { title: need(p.title, "Title"), body: p.body || "", ...(labels.length ? { labels } : {}) },
  });
  return { created: true, number: r.number, url: r.html_url };
});

export const APP_EXECUTORS: Record<string, Executor> = {
  "google.gmail": gmailSend,
  "google.sheets": sheets,
  "google.calendar": calendar,
  "google.drive": drive,
  "app.whatsappCloud": whatsappCloud,
  "app.telegram": telegram,
  "app.slack": slack,
  "app.discord": discord,
  "app.teams": teams,
  "app.twilio": twilio,
  "app.notion": notion,
  "app.airtable": airtable,
  "app.hubspot": hubspot,
  "app.trello": trello,
  "app.stripe": stripe,
  "app.github": github,
};
