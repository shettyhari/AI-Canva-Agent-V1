import crypto from "node:crypto";
// Tests for the creative web app. They never contact a real AI service: the provider calls
// are answered by a fake fetch. The PowerPoint export uses the real python-pptx library.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { createSecrets } from "../lib/secrets.mjs";
import { createStorage } from "../lib/store.mjs";
import { execFileSync } from "node:child_process";

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(here, "..");
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const FAKE_KEY = "sk-test-FAKEKEY-abcdef123456";

const copyReply = {
  headline: "Cold brew is back",
  subtext: "Iced, smooth, and ready for summer.",
  cta: "Order now",
  caption: "Summer is here #coldbrew #summer",
  imagePrompt: "A glass of iced coffee on a sunny terrace, calm space at the top",
};

// Answers provider calls without the network. Records what it was asked.
let analysisReply = { texts: [] };
function fakeFetch(calls) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} });
    const u = String(url);
    const ok = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { "content-type": "application/json" } });
    if (u.startsWith("https://api.anthropic.com/v1/messages")) {
      const reply = String(init.body || "").includes("rebuilt as editable text") ? analysisReply : copyReply;
      return ok({ content: [{ type: "text", text: JSON.stringify(reply) }] });
    }
    if (u.startsWith("https://api.openai.com/v1/chat/completions")) return ok({ choices: [{ message: { content: JSON.stringify(copyReply) } }] });
    if (u.startsWith("https://api.openai.com/v1/images/generations")) return ok({ data: [{ b64_json: PNG_1PX }] });
    if (u.includes("generativelanguage.googleapis.com")) return ok({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG_1PX } }] } }] });
    return new Response("not mocked", { status: 500 });
  };
}

let server, base, dataDir, calls;
let adminCookie = null;
const ADMIN_EMAIL = 'admin@theebg.com';
const ADMIN_PW = 'admin-password-123';

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acanva-test-'));
  calls = [];
  server = createApp({ dataDir, projectRoot: path.resolve(APP, '..'), fetchImpl: fakeFetch(calls), log: () => {}, masterKeyB64: Buffer.alloc(32, 7).toString('base64') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  // First run: the first account becomes the admin
  const r = await fetch(base + '/api/auth/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Admin', email: ADMIN_EMAIL, password: ADMIN_PW }) });
  assert.equal(r.status, 201, await r.clone().text());
  adminCookie = r.headers.get('set-cookie').split(';')[0];
});

after(() => server.close());

// Requests as the admin by default. Pass a cookie string to act as someone else.
const req = (method, url, body, cookie = adminCookie, extra = {}) =>
  fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });

test("API keys are encrypted at rest and never returned", async () => {
  const secrets = createSecrets(await createStorage({ dataDir }), { masterKeyB64: Buffer.alloc(32, 7).toString("base64") });
  await secrets.setKey("anthropic", FAKE_KEY);
  assert.equal(await secrets.getKey("anthropic"), FAKE_KEY);
  assert.equal((await secrets.status("anthropic")).saved, true);
  assert.equal((await secrets.status("anthropic")).hint, "…3456");

  const onDisk = fs.readFileSync(path.join(dataDir, "docs", "secrets", "anthropic.json"), "utf8");
  assert.equal(onDisk.includes(FAKE_KEY), false, "key must not be stored in plain text");

  const r = await req("PUT", "/api/settings/key", { provider: "openai", key: "sk-test-OPENAI-zzzz9999" });
  assert.equal(r.status, 200);
  const settings = await (await req("GET", "/api/settings")).text();
  assert.equal(settings.includes("sk-test-OPENAI-zzzz9999"), false);
  assert.equal(settings.includes(FAKE_KEY), false, "the Anthropic key is never returned in full");
  assert.equal(settings.includes("…3456"), true, "only the last four characters are shown");
});

test("settings: save models and brand, reject unknown providers", async () => {
  let r = await req("PUT", "/api/settings", { text: { provider: "openai", model: "gpt-4o-mini" }, brand: { name: "Govintham", primary: "#B8862B", font: "Georgia" } });
  let s = await r.json();
  assert.equal(s.text.provider, "openai");
  assert.equal(s.brand.name, "Govintham");
  assert.equal(s.brand.font, "Georgia");
  r = await req("PUT", "/api/settings/key", { provider: "nonsense", key: "x" });
  assert.equal(r.status, 400);
  // restore the default so later tests use the Anthropic copy path
  await req("PUT", "/api/settings", { text: { provider: "anthropic", model: "claude-sonnet-5-6" } });
});

test("creative: copy and photo generated, layered document saved", async () => {
  const r = await req("POST", "/api/creatives", { topic: "Our new cold brew is back", audience: "young professionals", format: "square" });
  assert.equal(r.status, 201, await r.clone().text());
  const { creative, imageNote } = await r.json();
  assert.equal(imageNote, null);
  assert.match(creative.id, /^[a-f0-9]{12}$/);
  assert.equal(creative.copy.headline, copyReply.headline);
  assert.equal(creative.hasBackground, true);
  const types = creative.layers.map((l) => l.id);
  assert.ok(types.includes("headline") && types.includes("cta") && types.includes("bg"));
  // the saved document must not hold any key
  const raw = fs.readFileSync(path.join(dataDir, "docs", "creatives", creative.id + ".json"), "utf8");
  assert.equal(raw.includes(FAKE_KEY), false);
  // the photo file exists
  assert.ok(fs.existsSync(path.join(dataDir, "files", "creatives", creative.id, "bg.png")));
  // the provider calls used the right auth headers
  const anth = calls.find((c) => c.url.includes("anthropic.com"));
  assert.equal(anth.headers["x-api-key"], FAKE_KEY);
});

test("editing: layers save and are validated", async () => {
  const list = await (await req("GET", "/api/creatives")).json();
  const id = list.creatives[0].id;
  const doc = (await (await req("GET", `/api/creatives/${id}`)).json()).creative;
  const layers = doc.layers.map((l) => (l.id === "headline" ? { ...l, text: "Edited headline", x: 90, color: "#112233" } : l));
  layers.push({ id: "extra", type: "text", name: "Extra", x: 10, y: 10, w: 200, h: 50, text: "<b>hi</b>", size: 30, color: "#000000", font: "Arial;drop table" });
  const r = await req("PUT", `/api/creatives/${id}`, { layers });
  assert.equal(r.status, 200);
  const saved = (await r.json()).creative;
  const head = saved.layers.find((l) => l.id === "headline");
  assert.equal(head.text, "Edited headline");
  assert.equal(head.color, "#112233");
  const extra = saved.layers.find((l) => l.id === "extra");
  assert.equal(extra.font.includes(";"), false, "font name is sanitised: no punctuation that could break the export");
  const bad = await req("PUT", `/api/creatives/${id}`, { layers: [{ id: "x", type: "script", name: "x" }] });
  assert.equal(bad.status, 400);
});

test("unknown or malformed creative ids are refused", async () => {
  assert.equal((await req("GET", "/api/creatives/../../etc")).status, 404);
  assert.equal((await req("GET", "/api/creatives/abcdefabcdef")).status, 404);
});

test("PowerPoint export writes an editable slide with the copy as text", async () => {
  const list = await (await req("GET", "/api/creatives")).json();
  const id = list.creatives[0].id;
  const r = await req("POST", `/api/creatives/${id}/export/pptx`);
  assert.equal(r.status, 200, await r.clone().text());
  const { url } = await r.json();
  const file = await req("GET", url);
  assert.equal(file.status, 200);
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.slice(0, 2).toString(), "PK", "a PPTX is a zip file");
  const xml = execFileSync("python", ["-c", `
import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); print(z.read('ppt/slides/slide1.xml').decode('utf8'))`, path.join(dataDir, "files", "creatives", id, "creative.pptx")], { encoding: "utf8" });
  assert.match(xml, /Edited headline/);
  assert.match(xml, /Order now/);
  assert.match(xml, /<p:pic>/, "the photo is a picture object");
});

test("regenerating the photo replaces it", async () => {
  const list = await (await req("GET", "/api/creatives")).json();
  const id = list.creatives[0].id;
  const r = await req("POST", `/api/creatives/${id}/background`, { prompt: "A new calm photo" });
  assert.equal(r.status, 200);
  const imgCall = calls.filter((c) => c.url.includes("images/generations")).pop();
  assert.ok(imgCall);
});

test("overview lists the project's blueprints and design templates", async () => {
  const o = await (await req("GET", "/api/overview")).json();
  assert.ok(o.blueprints.length >= 1);
  assert.ok(o.templates.every((t) => t.steps.some((s) => s.startsWith("design."))));
  assert.ok(Array.isArray(o.exports));
});

test("the static app is served and files outside it are not", async () => {
  const page = await req("GET", "/");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /AI Canva Agent/);
  assert.equal((await req("GET", "/../package.json")).status, 404);
});

test("sign-in is required for the app and its files", async () => {
  const anon = await req("GET", "/api/settings", null, null);
  assert.equal(anon.status, 401);
  assert.equal((await req("GET", "/api/creatives", null, null)).status, 401);
  const list = await (await req("GET", "/api/creatives")).json();
  const id = list.creatives[0].id;
  assert.equal((await req("GET", `/files/creatives/${id}/bg.png`, null, null)).status, 401);
  // the sign-in page itself is public
  assert.equal((await fetch(base + "/")).status, 200);
  const st = await (await fetch(base + "/api/auth/status")).json();
  assert.equal(st.setupNeeded, false);
  assert.equal(st.user, null);
});

test("wrong passwords are refused, then the sign-in is throttled", async () => {
  const post = (body) => fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  for (let i = 0; i < 5; i++) {
    const r = await post({ email: ADMIN_EMAIL, password: "wrong-password-xx" });
    assert.equal(r.status, 401);
  }
  const locked = await post({ email: ADMIN_EMAIL, password: ADMIN_PW });
  assert.equal(locked.status, 429, "even the right password is refused during the lock");
  // a different account on the same address is not locked by this one
  const other = await post({ email: "someone@theebg.com", password: "wrong-password-xx" });
  assert.equal(other.status, 401);
});

test("a correct sign-in gives an HttpOnly cookie; sign-out ends the session", async () => {
  // use a fresh address so the lock above does not apply to the admin in this test: sign in as the admin again after the lock window is not needed for the cookie check
  const made = await req("POST", "/api/users", { email: "tester@theebg.com", name: "Tester", role: "member" });
  assert.equal(made.status, 201);
  const { tempPassword } = await made.json();
  const r = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "tester@theebg.com", password: tempPassword }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const session = cookie.split(";")[0];
  // must change the temporary password before anything else
  const blocked = await req("GET", "/api/creatives", null, session);
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "password_change_required");
  const me = await req("GET", "/api/me", null, session);
  assert.equal(me.status, 200);
  const changed = await req("POST", "/api/auth/password", { current: tempPassword, next: "tester-new-pass-1" }, session);
  assert.equal(changed.status, 200);
  assert.equal((await req("GET", "/api/creatives", null, session)).status, 200);
  // members cannot manage settings or users
  assert.equal((await req("GET", "/api/users", null, session)).status, 403);
  assert.equal((await req("PUT", "/api/settings", { brand: { name: "Hacked" } }, session)).status, 403);
  // sign out
  await req("POST", "/api/auth/logout", null, session);
  assert.equal((await req("GET", "/api/creatives", null, session)).status, 401);
});

test("an admin can reset a password and disable an account", async () => {
  const list = await (await req("GET", "/api/users")).json();
  const tester = list.users.find((u) => u.email === "tester@theebg.com");
  const reset = await req("PATCH", `/api/users/${tester.id}`, { resetPassword: true });
  assert.equal(reset.status, 200);
  assert.ok((await reset.json()).tempPassword);
  const off = await req("PATCH", `/api/users/${tester.id}`, { disabled: true });
  assert.equal(off.status, 200);
  const r = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "tester@theebg.com", password: "tester-new-pass-1" }) });
  assert.equal(r.status, 401);
  // an admin cannot disable their own account
  const self = list.users.find((u) => u.email === ADMIN_EMAIL);
  assert.equal((await req("PATCH", `/api/users/${self.id}`, { disabled: true })).status, 400);
});

test("requests from another website are refused", async () => {
  const r = await req("POST", "/api/settings/test", { kind: "text" }, adminCookie, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

// A stand-in for a ChatGPT-made advert: a coloured panel with white headline text.
function makeAdImage(file) {
  execFileSync("python", ["-c", `
import sys
from PIL import Image, ImageDraw, ImageFont
im = Image.new("RGB", (400, 500))
px = im.load()
for y in range(500):
    for x in range(400):
        px[x, y] = (30 + x // 4, 90 + y // 6, 140)
d = ImageDraw.Draw(im)
try:
    f = ImageFont.truetype("arial.ttf", 56)
except Exception:
    f = ImageFont.load_default()
d.text((40, 60), "SUMMER SALE", fill=(255, 255, 255), font=f)
im.save(sys.argv[1], "PNG")
`, file]);
  return fs.readFileSync(file);
}

test("an imported creative becomes editable text layers over a cleaned photo", async () => {
  const file = path.join(dataDir, "ad-sample.png");
  const bytes = makeAdImage(file);
  analysisReply = { texts: [{ text: "SUMMER SALE", x: 0.08, y: 0.08, w: 0.84, h: 0.16, lines: 1, bold: true, italic: false, align: "center", color: "#FFFFFF", role: "headline" }] };
  const r = await req("POST", "/api/imports", { image: "data:image/png;base64," + bytes.toString("base64"), analyse: true });
  assert.equal(r.status, 201, await r.clone().text());
  const { creative, imageNote } = await r.json();
  assert.equal(imageNote, null);
  assert.equal(creative.format.key, "imported");
  assert.equal(creative.format.w, 400);
  assert.equal(creative.format.h, 500);
  const text = creative.layers.find((l) => l.type === "text");
  assert.equal(text.text, "SUMMER SALE");
  assert.equal(text.color, "#FFFFFF");
  assert.equal(creative.layers[0].type, "image", "the cleaned photo sits underneath");
  // the headline was removed from the picture
  const bg = await req("GET", `/files/creatives/${creative.id}/bg.png`);
  assert.equal(bg.status, 200);
  const out = path.join(dataDir, "clean-check.png");
  fs.writeFileSync(out, Buffer.from(await bg.arrayBuffer()));
  const bright = execFileSync("python", ["-c", `
from PIL import Image
im = Image.open(__import__('sys').argv[1]).convert('RGB')
box = im.crop((30, 55, 370, 125))
px = list(box.getdata())
print(sum(1 for p in px if min(p) > 200))
`, out]).toString().trim();
  assert.ok(Number(bright) < 40, `white text should be mostly gone, found ${bright} white pixels`);
});

test("an import without a text key keeps the picture and says why", async () => {
  // remove the saved text key for this test only
  await req("PUT", "/api/settings/key", { provider: "anthropic", clear: true });
  const file = path.join(dataDir, "ad-nokey.png");
  const bytes = makeAdImage(file);
  const r = await req("POST", "/api/imports", { image: "data:image/png;base64," + bytes.toString("base64"), analyse: true });
  assert.equal(r.status, 201);
  const { creative, imageNote } = await r.json();
  assert.match(imageNote, /No text key/);
  assert.equal(creative.layers.filter((l) => l.type === "text").length, 0);
});

test("import rejects files that are not images", async () => {
  const r = await req("POST", "/api/imports", { image: "data:text/plain;base64,aGVsbG8=", analyse: false });
  assert.equal(r.status, 400);
});

test("a very small imported image still exports to PowerPoint", async () => {
  // 1 x 1 pixel PNG: a slide this small is below PowerPoint's 1-inch minimum
  const PNG1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const r = await req("POST", "/api/imports", { image: "data:image/png;base64," + PNG1, analyse: false });
  assert.equal(r.status, 201);
  const { creative } = await r.json();
  const x = await req("POST", `/api/creatives/${creative.id}/export/pptx`, {});
  assert.equal(x.status, 200, await x.clone().text());
});

// A stand-in for Postgres: answers the handful of statements lib/store.mjs uses.
function fakePool() {
  const docs = new Map(); // "ns|k" -> value
  const files = new Map(); // path -> { content_type, data }
  return {
    docs, files,
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, " ").trim();
      if (/^create table/.test(s)) return { rows: [], rowCount: 0 };
      if (/^insert into app_docs/.test(s)) { docs.set(`${params[0]}|${params[1]}`, JSON.parse(params[2])); return { rows: [], rowCount: 1 }; }
      if (/^select v from app_docs/.test(s)) { const v = docs.get(`${params[0]}|${params[1]}`); return { rows: v === undefined ? [] : [{ v }], rowCount: v === undefined ? 0 : 1 }; }
      if (/^select k, v from app_docs/.test(s)) {
        const rows = [...docs.entries()].filter(([k]) => k.startsWith(params[0] + "|")).map(([k, v]) => ({ k: k.split("|")[1], v })).sort((a, b) => (a.k < b.k ? -1 : 1));
        return { rows, rowCount: rows.length };
      }
      if (/^delete from app_docs/.test(s)) { docs.delete(`${params[0]}|${params[1]}`); return { rows: [], rowCount: 1 }; }
      if (/^insert into app_files/.test(s)) { files.set(params[0], { content_type: params[1], data: Buffer.from(params[2]) }); return { rows: [], rowCount: 1 }; }
      if (/^select data from app_files/.test(s)) { const f = files.get(params[0]); return { rows: f ? [{ data: f.data }] : [], rowCount: f ? 1 : 0 }; }
      if (/^select 1 from app_files/.test(s)) return { rows: [], rowCount: files.has(params[0]) ? 1 : 0 };
      if (/^delete from app_files/.test(s)) {
        for (const p of [...files.keys()]) if (p === params[0] || p.startsWith(params[0] + "/")) files.delete(p);
        return { rows: [], rowCount: 0 };
      }
      throw new Error("fake pool does not know: " + s);
    },
  };
}

test("hosted storage: two app instances share sign-in, creatives and files", async () => {
  const pool = fakePool();
  const { createStorage } = await import("../lib/store.mjs");
  const storage = await createStorage({ pool });
  assert.equal(storage.mode, "hosted");
  const opts = { storage, fetchImpl: fakeFetch([]), masterKeyB64: Buffer.alloc(32, 9).toString("base64"), log: () => {} };
  const a = createApp(opts);
  const b = createApp(opts); // a second instance, like another serverless invocation
  await new Promise((r) => a.listen(0, "127.0.0.1", r));
  await new Promise((r) => b.listen(0, "127.0.0.1", r));
  const urlA = `http://127.0.0.1:${a.address().port}`;
  const urlB = `http://127.0.0.1:${b.address().port}`;
  try {
    const setup = await fetch(urlA + "/api/auth/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Hosted", email: "hosted@example.test", password: "hosted-pass-1234" }) });
    assert.equal(setup.status, 201);
    // sign in on instance A, then use the cookie on instance B
    const login = await fetch(urlA + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "hosted@example.test", password: "hosted-pass-1234" }) });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const onB = await fetch(urlB + "/api/creatives", { headers: { cookie } });
    assert.equal(onB.status, 200, "the session must work on another instance");
    // a key saved through one instance is usable by the other
    const k = await fetch(urlA + "/api/settings/key", { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ provider: "openai", key: "sk-test-HOSTED-abcd1234" }) });
    assert.equal(k.status, 200);
    const st = await (await fetch(urlB + "/api/settings", { headers: { cookie } })).json();
    assert.equal(st.keys.openai.hint, "…1234");
    // an import stores the photo as a file in the database, not on disk
    const png = makeAdImage(path.join(os.tmpdir(), "hosted-ad.png"));
    const imp = await fetch(urlA + "/api/imports", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ image: "data:image/png;base64," + png.toString("base64"), analyse: false }) });
    assert.equal(imp.status, 201, await imp.clone().text());
    const { creative } = await imp.json();
    const photo = await fetch(urlB + `/files/creatives/${creative.id}/bg.png`, { headers: { cookie } });
    assert.equal(photo.status, 200, "the photo is served by the other instance");
    assert.equal(pool.files.has(`creatives/${creative.id}/bg.png`), true);
    // the export file is also stored in the database
    const exp = await fetch(urlB + `/api/creatives/${creative.id}/export/pptx`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: "{}" });
    assert.equal(exp.status, 200, await exp.clone().text());
    assert.equal(pool.files.has(`creatives/${creative.id}/creative.pptx`), true);
  } finally {
    a.close();
    b.close();
  }
});

test("hosted storage without MASTER_KEY refuses to save keys", async () => {
  const pool = fakePool();
  const { createStorage } = await import("../lib/store.mjs");
  const { createSecrets } = await import("../lib/secrets.mjs");
  const secrets = createSecrets(await createStorage({ pool }), {});
  await assert.rejects(() => secrets.setKey("openai", "sk-test-NOMASTER-1234"), /MASTER_KEY is not set/);
});

// Runs the real Python service on a local port and points the app at it.
import { spawn } from "node:child_process";
import { createPyClient } from "../lib/pyclient.mjs";

test("the Python service: refuses wrong tokens, and runs import and PPTX export", async () => {
  const PORT = 8799;
  const TOKEN = "test-token-" + crypto.randomBytes(8).toString("hex");
  const svc = spawn("python", [path.join(APP, "service", "server.py")], {
    env: { ...process.env, PY_SERVICE_TOKEN: TOKEN, PORT: String(PORT), HOST: "127.0.0.1" },
  });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("service did not start")), 60000);
      svc.stdout.on("data", (d) => { if (String(d).includes("acanva python service")) { clearTimeout(t); resolve(); } });
      svc.stderr.on("data", () => {});
      svc.on("exit", (code) => { clearTimeout(t); reject(new Error("service exited " + code)); });
    });
    const url = `http://127.0.0.1:${PORT}`;
    const bad = await fetch(url + "/info", { method: "POST", headers: { authorization: "Bearer wrong" }, body: Buffer.from("x") });
    assert.equal(bad.status, 401);
    const health = await fetch(url + "/health");
    assert.equal(health.status, 200);

    const py = createPyClient({ url, token: TOKEN });
    const png = makeAdImage(path.join(os.tmpdir(), "svc-ad.png"));
    assert.deepEqual(await py.info(png), { width: 400, height: 500 });
    const jpg = await py.vision(png);
    assert.equal(jpg[0], 0xff, "vision returns a JPEG");
    const cleaned = await py.clean(png, [{ x: 20, y: 40, w: 340, h: 110 }]);
    assert.equal(cleaned.subarray(1, 4).toString(), "PNG", "clean returns a PNG");
    const pptx = await py.pptx({ format: { w: 400, h: 500 }, layers: [
      { id: "bg", type: "image", x: 0, y: 0, w: 400, h: 500 },
      { id: "t", type: "text", x: 20, y: 20, w: 300, h: 60, text: "SERVICE TEXT", size: 40, color: "#000000", align: "left", valign: "top", font: "Arial" },
    ] }, png);
    assert.equal(pptx.subarray(0, 2).toString(), "PK", "pptx is a zip file");
    const zipText = execFileSync("python", ["-c", `import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.read('ppt/slides/slide1.xml').decode('utf8'))`, await writeTmp(pptx)], { encoding: "utf8" });
    assert.match(zipText, /SERVICE TEXT/);
  } finally {
    svc.kill();
  }
});

async function writeTmp(bytes) {
  const f = path.join(os.tmpdir(), "svc-" + crypto.randomBytes(4).toString("hex") + ".pptx");
  fs.writeFileSync(f, bytes);
  return f;
}

test("the app in service mode: import and PPTX export run through the Python service", async () => {
  const PORT = 8798;
  const TOKEN = "app-token-" + crypto.randomBytes(8).toString("hex");
  const svc = spawn("python", [path.join(APP, "service", "server.py")], {
    env: { ...process.env, PY_SERVICE_TOKEN: TOKEN, PORT: String(PORT), HOST: "127.0.0.1" },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acanva-svcapp-"));
  const app = createApp({ dataDir: dir, pyClient: createPyClient({ url: `http://127.0.0.1:${PORT}`, token: TOKEN }), fetchImpl: fakeFetch([]), log: () => {} });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("service did not start")), 60000);
      svc.stdout.on("data", (d) => { if (String(d).includes("acanva python service")) { clearTimeout(t); resolve(); } });
      svc.stderr.on("data", () => {});
    });
    await new Promise((r) => app.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${app.address().port}`;
    const setup = await fetch(base + "/api/auth/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Svc", email: "svc@example.test", password: "svc-pass-1234" }) });
    assert.equal(setup.status, 201);
    const cookie = setup.headers.get("set-cookie").split(";")[0];
    const png = makeAdImage(path.join(os.tmpdir(), "svcapp-ad.png"));
    const imp = await fetch(base + "/api/imports", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ image: "data:image/png;base64," + png.toString("base64"), analyse: false }) });
    assert.equal(imp.status, 201, await imp.clone().text());
    const { creative } = await imp.json();
    assert.equal(creative.format.w, 400);
    const exp = await fetch(base + `/api/creatives/${creative.id}/export/pptx`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: "{}" });
    assert.equal(exp.status, 200, await exp.clone().text());
    const file = await fetch(base + `/files/creatives/${creative.id}/creative.pptx`, { headers: { cookie } });
    assert.equal((await file.arrayBuffer()).byteLength > 1000, true);
  } finally {
    app.close();
    svc.kill();
  }
});
