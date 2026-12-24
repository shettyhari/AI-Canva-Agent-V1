import type { ExecCtx } from "../engine/runner";
import type { Item } from "../types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function credential(ctx: ExecCtx, id: string, label: string) {
  const c = ctx.credential(id);
  if (!c) throw new Error(`Select your ${label} in this module (add it on the Connections page first).`);
  return c.data;
}

const htmlToText = (html: string) =>
  html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

interface EmailState {
  uidValidity: string;
  lastUid: number;
}

/** Read emails that arrived since the previous run (first run: the last N hours). Never deletes anything. */
export async function readEmail(ctx: ExecCtx): Promise<Record<string, Item[]>> {
  const p = ctx.params(0);
  if (["gmail", "google"].includes(ctx.credential(p.credential)?.type ?? "")) return readGmail(ctx, p);
  const c = credential(ctx, p.credential, "email account");
  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const port = Number(c.port) || 993;
  const client = new ImapFlow({
    host: c.host,
    port,
    secure: port === 993,
    auth: { user: c.user, pass: String(c.pass ?? "").replace(/\s+/g, "") }, // Gmail shows app passwords with spaces
    logger: false,
  });
  try {
    await client.connect();
  } catch (e: any) {
    const hint = /auth|credentials|login/i.test(e?.message + (e?.responseText ?? ""))
      ? " Check the email address and App Password (Gmail needs 2-step verification and an App Password)."
      : "";
    throw new Error(`Could not connect to ${c.host}: ${e?.responseText || e?.message}.${hint}`);
  }

  try {
    const mailbox = p.mailbox || "INBOX";
    const box = await client.mailboxOpen(mailbox, { readOnly: !p.markAsRead });
    const validity = String(box.uidValidity);
    const prev = ctx.state.get() as EmailState | undefined;
    const resume = prev && prev.uidValidity === validity;
    const unread = p.unreadOnly ? { seen: false } : {};
    const since = new Date(Date.now() - Math.max(1, Number(p.firstRunHours) || 12) * 3600_000);

    let uids: number[];
    if (resume) {
      const found = await client.search({ uid: `${prev!.lastUid + 1}:*`, ...unread }, { uid: true });
      uids = (found || []).filter((u) => u > prev!.lastUid); // "n:*" also returns the newest message if n is past the end
    } else {
      // IMAP "since" is by day, so filter by exact time below.
      uids = (await client.search({ since, ...unread }, { uid: true })) || [];
    }
    uids.sort((a, b) => a - b);

    const max = Math.max(1, Math.min(200, Number(p.maxEmails) || 50));
    const take = uids.slice(-max);
    if (uids.length > max) ctx.log(`${uids.length} new emails; only the newest ${max} are included.`);

    const items: Item[] = [];
    if (take.length) {
      const msgs = await client.fetchAll(
        take.join(","),
        { uid: true, envelope: true, internalDate: true, flags: true, source: { maxLength: 300_000 } },
        { uid: true },
      );
      for (const m of msgs) {
        const date = new Date(m.internalDate ?? m.envelope?.date ?? Date.now());
        if (!resume && date < since) continue;
        const parsed = m.source ? await simpleParser(m.source) : null;
        const body = (parsed?.text || (parsed?.html ? htmlToText(parsed.html) : "")).replace(/\s+/g, " ").trim();
        const from = m.envelope?.from?.[0];
        items.push({
          uid: m.uid,
          from: from?.address ?? "",
          fromName: from?.name || from?.address || "",
          subject: m.envelope?.subject || parsed?.subject || "(no subject)",
          date: date.toISOString(),
          preview: body.slice(0, 500),
          unread: !m.flags?.has("\\Seen"),
          hasAttachments: (parsed?.attachments?.length ?? 0) > 0,
        });
      }
      if (p.markAsRead) await client.messageFlagsAdd(take.join(","), ["\\Seen"], { uid: true });
    }

    const newest = uids.length ? uids[uids.length - 1] : resume ? prev!.lastUid : Math.max(0, (box.uidNext ?? 1) - 1);
    ctx.state.set({ uidValidity: validity, lastUid: newest } satisfies EmailState);
    ctx.log(`${items.length} new email(s) in ${mailbox}${resume ? " since the last run" : ` from the last ${p.firstRunHours} hours`}.`);
    return { main: items };
  } finally {
    await client.logout().catch(() => {});
  }
}

interface GmailState {
  mode: "gmail";
  lastMs: number; // internalDate of the newest email already returned
  ids: string[]; // ids with exactly that timestamp (to avoid repeats)
}

const header = (msg: any, name: string): string =>
  msg.payload?.headers?.find((h: any) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

function parseFrom(v: string) {
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || m[2], address: m[2].trim() } : { name: v.trim(), address: v.trim() };
}

/** Plain text of a Gmail message (falls back to its HTML) and whether it has attachments. */
function gmailBody(payload: any): { text: string; attachments: boolean } {
  let plain = "", html = "", attachments = false;
  const walk = (part: any) => {
    if (!part) return;
    if (part.filename) attachments = true;
    const data = part.body?.data ? Buffer.from(part.body.data, "base64url").toString("utf8") : "";
    if (!part.filename && part.mimeType === "text/plain" && !plain) plain = data;
    if (!part.filename && part.mimeType === "text/html" && !html) html = data;
    (part.parts ?? []).forEach(walk);
  };
  walk(payload);
  return { text: plain || htmlToText(html), attachments };
}

/** Gmail connected with Google sign-in: read-only access through the Gmail API. */
async function readGmail(ctx: ExecCtx, p: Record<string, any>): Promise<Record<string, Item[]>> {
  const { accessToken, gmailApi } = await import("../google");
  const cred = ctx.credential(p.credential)!.data;
  if (cred.scopes && !String(cred.scopes).includes("gmail.readonly")) {
    throw new Error("This Google connection can't read Gmail. Click 'Connect Google' again and tick 'Gmail: read emails'.");
  }
  const token = await accessToken(cred.refreshToken);
  const prev = ctx.state.get() as GmailState | undefined;
  const resume = prev?.mode === "gmail";
  const sinceMs = resume ? prev!.lastMs : Date.now() - Math.max(1, Number(p.firstRunHours) || 12) * 3600_000;
  const folder = String(p.mailbox || "INBOX");
  const q = [
    `after:${Math.floor(sinceMs / 1000) - 1}`,
    folder.toUpperCase() === "INBOX" ? "in:inbox" : `label:"${folder}"`,
    p.unreadOnly ? "is:unread" : "",
  ].filter(Boolean).join(" ");
  if (p.markAsRead) ctx.log("'Mark them as read' is not available: the Gmail connection is read-only.");

  // Newest first; collect ids page by page.
  const ids: string[] = [];
  let pageToken = "";
  do {
    const page = await gmailApi(token, `messages?${new URLSearchParams({ q, maxResults: "100", ...(pageToken ? { pageToken } : {}) })}`);
    ids.push(...(page.messages ?? []).map((m: any) => m.id));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken && ids.length < 500);

  // Fetch details, 5 at a time.
  const msgs: any[] = [];
  for (let i = 0; i < ids.length; i += 5) {
    msgs.push(...(await Promise.all(ids.slice(i, i + 5).map((id) => gmailApi(token, `messages/${id}?format=full`)))));
  }
  const fresh = msgs
    .map((m) => ({ m, t: Number(m.internalDate) }))
    .filter(({ m, t }) => (resume ? t > prev!.lastMs || (t === prev!.lastMs && !prev!.ids.includes(m.id)) : t >= sinceMs))
    .sort((a, b) => a.t - b.t);

  const max = Math.max(1, Math.min(200, Number(p.maxEmails) || 50));
  if (fresh.length > max) ctx.log(`${fresh.length} new emails; only the newest ${max} are included.`);
  const items: Item[] = fresh.slice(-max).map(({ m, t }) => {
    const from = parseFrom(header(m, "From"));
    const body = gmailBody(m.payload);
    return {
      id: m.id,
      threadId: m.threadId,
      from: from.address,
      fromName: from.name,
      subject: header(m, "Subject") || "(no subject)",
      date: new Date(t).toISOString(),
      preview: (body.text || m.snippet || "").replace(/\s+/g, " ").trim().slice(0, 500),
      unread: (m.labelIds ?? []).includes("UNREAD"),
      hasAttachments: body.attachments,
      link: `https://mail.google.com/mail/u/0/#all/${m.id}`,
    };
  });

  const newest = fresh.length ? fresh[fresh.length - 1].t : resume ? prev!.lastMs : Date.now() - 60_000;
  ctx.state.set({
    mode: "gmail",
    lastMs: newest,
    ids: fresh.filter((f) => f.t === newest).map((f) => f.m.id).concat(resume && newest === prev!.lastMs ? prev!.ids : []),
  } satisfies GmailState);
  ctx.log(`${items.length} new email(s) in ${cred.email}${resume ? " since the last run" : ` from the last ${p.firstRunHours} hours`}.`);
  return { main: items };
}

/** Split a long message at line breaks so each part fits in one WhatsApp message. */
function chunks(text: string, size = 1500): string[] {
  const out: string[] = [];
  let cur = "";
  for (const line of text.split("\n")) {
    if (cur && (cur + "\n" + line).length > size) { out.push(cur); cur = ""; }
    cur = cur ? cur + "\n" + line : line;
    while (cur.length > size) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Send a WhatsApp message to your own number through CallMeBot. */
export async function sendWhatsApp(ctx: ExecCtx): Promise<Record<string, Item[]>> {
  const out: Item[] = [];
  for (let i = 0; i < Math.max(1, ctx.items.length); i++) {
    const p = ctx.params(i);
    const c = credential(ctx, p.credential, "WhatsApp (CallMeBot)");
    const text = String(p.message ?? "").trim();
    if (!text) throw new Error("The message is empty. Check the 'Message' field.");
    const parts = chunks(text);
    for (const [n, part] of parts.entries()) {
      const url =
        "https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent(String(c.phone).replace(/[\s-]/g, "")) +
        "&text=" + encodeURIComponent(parts.length > 1 ? `${part}\n_(${n + 1}/${parts.length})_` : part) +
        "&apikey=" + encodeURIComponent(c.apiKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      const body = (await res.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (!res.ok || /apikey is invalid|error|not (allowed|registered)|you need/i.test(body)) {
        throw new Error(`CallMeBot did not accept the message (HTTP ${res.status}): ${body.slice(0, 300)}`);
      }
      ctx.log(`Part ${n + 1}/${parts.length}: ${body.slice(0, 120)}`);
      if (n < parts.length - 1) await sleep(3000); // CallMeBot rate limit
    }
    out.push({ sent: true, parts: parts.length, characters: text.length });
  }
  return { main: out };
}
