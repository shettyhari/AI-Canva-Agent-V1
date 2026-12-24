// AI Canva Agent web app: sign-in, dashboard, creative generation, layered editor, PPTX export, Settings.
// Run:  node creative-app/server.mjs      then open http://127.0.0.1:8787
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSecrets } from "./lib/secrets.mjs";
import { TEXT_PROVIDERS, IMAGE_PROVIDERS, generateCopy, generateImage } from "./lib/providers.mjs";
import { createStore, FORMATS, DEFAULT_BRAND } from "./lib/creatives.mjs";
import { loadOverview } from "./lib/overview.mjs";
import { createAuth, authError } from "./lib/auth.mjs";
import { importImage } from "./lib/importer.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, "public");
const PROJECT_ROOT = path.resolve(here, "..");
const MAX_BODY = 2 * 1024 * 1024;

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation" };

export function createApp({ dataDir = path.join(here, "data"), projectRoot = PROJECT_ROOT, fetchImpl = fetch, cookieSecure = process.env.COOKIE_SECURE === "1", log = console.log } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const auth = createAuth(dataDir, { cookieSecure, log });
  const secrets = createSecrets(dataDir);
  const store = createStore(dataDir);
  const settingsFile = path.join(dataDir, "settings.json");

  function loadSettings() {
    const saved = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, "utf8")) : {};
    return {
      text: { provider: "anthropic", model: TEXT_PROVIDERS.anthropic.defaultModel, ...saved.text },
      image: { provider: "openai", model: IMAGE_PROVIDERS.openai.defaultModel, ...saved.image },
      brand: { ...DEFAULT_BRAND, ...saved.brand },
    };
  }
  function saveSettings(s) {
    fs.writeFileSync(settingsFile, JSON.stringify(s, null, 2));
  }
  const keyFor = (p) => secrets.getKey(p);

  async function settingsView() {
    const s = loadSettings();
    const keys = {};
    for (const p of new Set([...Object.keys(TEXT_PROVIDERS), ...Object.keys(IMAGE_PROVIDERS)])) keys[p] = secrets.status(p);
    return { ...s, providers: { text: TEXT_PROVIDERS, image: IMAGE_PROVIDERS }, keys, formats: FORMATS };
  }

  async function createCreative(body) {
    const s = loadSettings();
    const brief = {
      topic: clean(body.topic, 400),
      audience: clean(body.audience, 200),
      offer: clean(body.offer, 200),
      format: FORMATS[body.format] ? body.format : "square",
      brand: s.brand.name,
    };
    if (!brief.topic) throw httpError(400, "Describe the creative first.");
    const textKey = keyFor(s.text.provider);
    if (!textKey) throw httpError(400, `Add your ${TEXT_PROVIDERS[s.text.provider].label} key in Settings first.`);

    const copy = await generateCopy({ provider: s.text.provider, model: s.text.model, key: textKey, brief, fetchImpl });
    let background = null;
    let imageNote = null;
    if (body.withImage !== false) {
      const imgKey = keyFor(s.image.provider);
      if (imgKey) {
        background = await generateImage({ provider: s.image.provider, model: s.image.model, key: imgKey, prompt: copy.imagePrompt, format: brief.format, fetchImpl });
      } else {
        imageNote = `No ${IMAGE_PROVIDERS[s.image.provider].label} key saved, so the photo was skipped. Add one in Settings and use "Regenerate photo".`;
      }
    }
    const doc = store.create({ brief, format: brief.format, copy, brand: s.brand, background });
    return { creative: doc, imageNote };
  }

  // ---- routing ----------------------------------------------------------------
  async function handle(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;

    if (p.startsWith("/api/auth/")) return authApi(req, res, url);

    const mutating = !["GET", "HEAD"].includes(req.method);
    if (mutating && !sameOrigin(req)) return json(res, 403, { error: "Request blocked: it did not come from this app." });

    if (p.startsWith("/api/")) {
      const user = auth.userFrom(req);
      if (!user) return json(res, 401, { error: "Sign in first." });
      if (user.mustChange && p !== "/api/me") return json(res, 403, { error: "Set a new password first.", code: "password_change_required" });
      return api(req, res, url, user);
    }

    if (p.startsWith("/files/creatives/")) {
      if (!auth.userFrom(req)) return json(res, 401, { error: "Sign in first." });
      const [, , , id, name] = p.split("/");
      if (!["bg.png", "creative.pptx"].includes(name)) return notFound(res);
      const file = store.fileIn(id, name);
      if (!file) return notFound(res);
      return sendFile(res, file, name.endsWith(".pptx") ? "attachment; filename=\"creative.pptx\"" : null);
    }

    // Static app files (the page itself asks the server who is signed in)
    const rel = p === "/" ? "index.html" : p.slice(1);
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return notFound(res);
    return sendFile(res, file);
  }

  async function authApi(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    try {
      if (p === "/api/auth/status" && m === "GET") {
        const user = auth.userFrom(req);
        return json(res, 200, { setupNeeded: auth.needsSetup(), user: user ? auth.publicUser(user) : null });
      }
      if (p === "/api/auth/setup" && m === "POST") {
        const b = await readBody(req);
        const out = auth.setup({ email: b.email, name: b.name, password: b.password });
        res.setHeader("set-cookie", out.cookie);
        return json(res, 201, { user: out.user });
      }
      if (p === "/api/auth/login" && m === "POST") {
        if (!sameOrigin(req)) return json(res, 403, { error: "Request blocked." });
        const b = await readBody(req);
        const out = auth.login({ email: b.email, password: b.password, ip: req.socket.remoteAddress });
        res.setHeader("set-cookie", out.cookie);
        return json(res, 200, { user: out.user });
      }
      if (p === "/api/auth/logout" && m === "POST") {
        auth.logout(req);
        res.setHeader("set-cookie", auth.logoutCookie());
        return json(res, 200, { ok: true });
      }
      if (p === "/api/auth/password" && m === "POST") {
        const user = auth.userFrom(req);
        if (!user) return json(res, 401, { error: "Sign in first." });
        const b = await readBody(req);
        return json(res, 200, { user: auth.changeOwnPassword(user, { current: b.current, next: b.next }) });
      }
      throw httpError(404, "Not found.");
    } catch (err) {
      return json(res, err.status || 500, { error: err.status ? err.message : "Something went wrong: " + safeMessage(err) });
    }
  }

  async function api(req, res, url, user) {
    const p = url.pathname;
    const m = req.method;
    const admin = () => { if (user.role !== "admin") throw httpError(403, "Only admins can do that."); };
    try {
      if (p === "/api/me" && m === "GET") return json(res, 200, { user: auth.publicUser(user) });

      // ---- users (admin)
      if (p === "/api/users" && m === "GET") { admin(); return json(res, 200, { users: auth.listUsers() }); }
      if (p === "/api/users" && m === "POST") {
        admin();
        const b = await readBody(req);
        return json(res, 201, auth.addMember(clean(b.email, 200), clean(b.name, 80), b.role));
      }
      const um = /^\/api\/users\/([a-f0-9]{16})$/.exec(p);
      if (um && m === "PATCH") {
        admin();
        const b = await readBody(req);
        return json(res, 200, auth.updateUser(um[1], { role: b.role, disabled: b.disabled, resetPassword: !!b.resetPassword }, user));
      }

      if (p === "/api/settings" && m === "GET") return json(res, 200, await settingsView());
      if (p === "/api/settings" && m === "PUT") {
        admin();
        const b = await readBody(req);
        const cur = loadSettings();
        if (b.text) cur.text = { provider: pick(b.text.provider, TEXT_PROVIDERS, "anthropic"), model: clean(b.text.model, 80) || TEXT_PROVIDERS[pick(b.text.provider, TEXT_PROVIDERS, "anthropic")].defaultModel };
        if (b.image) cur.image = { provider: pick(b.image.provider, IMAGE_PROVIDERS, "openai"), model: clean(b.image.model, 80) || IMAGE_PROVIDERS[pick(b.image.provider, IMAGE_PROVIDERS, "openai")].defaultModel };
        if (b.brand) cur.brand = sanitiseBrand(b.brand);
        saveSettings(cur);
        return json(res, 200, await settingsView());
      }
      if (p === "/api/settings/key" && m === "PUT") {
        admin();
        const b = await readBody(req);
        const provider = b.provider;
        if (!TEXT_PROVIDERS[provider] && !IMAGE_PROVIDERS[provider]) throw httpError(400, "Unknown provider.");
        if (b.clear) secrets.clearKey(provider);
        else if (typeof b.key === "string" && b.key.trim()) {
          if (b.key.length > 400) throw httpError(400, "That key looks too long.");
          secrets.setKey(provider, b.key);
        }
        return json(res, 200, await settingsView());
      }
      if (p === "/api/settings/test" && m === "POST") {
        admin();
        const b = await readBody(req);
        const s = loadSettings();
        if (b.kind === "text") {
          const key = keyFor(s.text.provider);
          if (!key) throw httpError(400, "No key saved for the text provider.");
          const copy = await generateCopy({ provider: s.text.provider, model: s.text.model, key, brief: { topic: "A test: fresh cold brew for summer" }, fetchImpl });
          return json(res, 200, { ok: true, message: `Working. Sample headline: "${copy.headline}"` });
        }
        if (b.kind === "image") {
          const key = keyFor(s.image.provider);
          if (!key) throw httpError(400, "No key saved for the image provider.");
          const png = await generateImage({ provider: s.image.provider, model: s.image.model, key, prompt: "A plain green leaf on a white background", format: "square", fetchImpl });
          return json(res, 200, { ok: true, message: `Working. Received ${Math.round(png.length / 1024)} KB.` });
        }
        throw httpError(400, "Choose text or image.");
      }
      if (p === "/api/overview" && m === "GET") {
        return json(res, 200, { ...loadOverview(projectRoot), creatives: store.list(), formats: FORMATS });
      }
      if (p === "/api/imports" && m === "POST") {
        const b = await readBody(req, 25 * 1024 * 1024);
        const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+\/=]+)$/.exec(b.image || "");
        if (!match) throw httpError(400, "Choose a PNG, JPG or WebP image.");
        const s = loadSettings();
        const out = await importImage({
          dataDir,
          bytes: Buffer.from(match[2], "base64"),
          ext: match[1] === "jpeg" ? "jpg" : match[1],
          analyse: b.analyse !== false,
          provider: s.text.provider,
          model: s.text.model,
          key: keyFor(s.text.provider),
          brand: s.brand,
          fetchImpl,
          store,
        });
        return json(res, 201, out);
      }
      if (p === "/api/creatives" && m === "GET") return json(res, 200, { creatives: store.list() });
      if (p === "/api/creatives" && m === "POST") {
        const b = await readBody(req);
        return json(res, 201, await createCreative(b));
      }
      const cm = /^\/api\/creatives\/([a-f0-9]{12})((?:\/[a-z-]+)*)$/.exec(p);
      if (cm) {
        const id = cm[1];
        const action = cm[2] || "";
        if (action === "" && m === "GET") return json(res, 200, { creative: store.get(id), formats: FORMATS });
        if (action === "" && m === "PUT") {
          const b = await readBody(req);
          return json(res, 200, { creative: store.save(id, b) });
        }
        if (action === "/background" && m === "POST") {
          const b = await readBody(req);
          const s = loadSettings();
          const doc = store.get(id);
          const key = keyFor(s.image.provider);
          if (!key) throw httpError(400, `Add your ${IMAGE_PROVIDERS[s.image.provider].label} key in Settings first.`);
          const prompt = clean(b.prompt, 1500) || doc.copy.imagePrompt;
          const png = await generateImage({ provider: s.image.provider, model: s.image.model, key, prompt, format: doc.format.key, fetchImpl });
          return json(res, 200, { creative: store.setBackground(id, png) });
        }
        if (action === "/export/pptx" && m === "POST") {
          await store.exportPptx(id);
          return json(res, 200, { url: `/files/creatives/${id}/creative.pptx` });
        }
      }
      throw httpError(404, "Not found.");
    } catch (err) {
      const status = err.status || 500;
      return json(res, status, { error: status === 500 ? "Something went wrong: " + safeMessage(err) : err.message });
    }
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) json(res, 500, { error: safeMessage(err) });
    });
  });
}

// ---- helpers ---------------------------------------------------------------

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function notFound(res) {
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("Not found");
}

function sendFile(res, file, disposition) {
  const headers = { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache" };
  if (disposition) headers["content-disposition"] = disposition;
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

// Requests that change data must come from this app's own origin (or have no Origin header, e.g. curl).
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch (_) {
    return false;
  }
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(httpError(413, "Request too large.")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch (_) { reject(httpError(400, "Send JSON.")); }
    });
    req.on("error", reject);
  });
}

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const pick = (v, table, fallback) => (table[v] ? v : fallback);
function sanitiseBrand(b) {
  const hex = (v, f) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : f);
  return {
    name: clean(b.name, 60) || DEFAULT_BRAND.name,
    primary: hex(b.primary, DEFAULT_BRAND.primary),
    ink: hex(b.ink, DEFAULT_BRAND.ink),
    panel: hex(b.panel, DEFAULT_BRAND.panel),
    onPrimary: hex(b.onPrimary, DEFAULT_BRAND.onPrimary),
    font: clean(b.font, 40).replace(/[^A-Za-z0-9 \-]/g, "") || "Arial",
  };
}
// Error text from providers can contain a key if a provider echoes it back; strip anything key-like.
function safeMessage(err) {
  return String(err.message || err).replace(/(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,})/g, "[hidden]").slice(0, 300);
}

// Start the server when run directly
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || "127.0.0.1";
  createApp().listen(port, host, () => {
    console.log(`AI Canva Agent web app running on http://${host}:${port}`);
  });
}
