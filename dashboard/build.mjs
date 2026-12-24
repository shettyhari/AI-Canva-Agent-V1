// Builds dashboard/index.html for the AI Canva Agent workflow.
// Reads the project folders directly (make/, workflow-platform/, exports/) and writes one
// self-contained HTML file. Run from the project root:  node dashboard/build.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dashboard", "index.html");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

// ---- Make.com blueprints -------------------------------------------------
const MODULE_LABELS = {
  "gateway:CustomWebHook": "Receive request (webhook)",
  "gateway:WebhookRespond": "Send response",
  "util:SetVariables": "Set variables",
  "json:TransformToJSON": "Build JSON",
  "json:ParseJSON": "Parse AI reply",
  "http:ActionSendData": "Call AI / Telegram API",
  "builtin:BasicRouter": "Route by message type",
};
function readBlueprints() {
  const dir = path.join(ROOT, "make");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".blueprint.json")).map((f) => {
    const full = path.join(dir, f);
    try {
      const d = JSON.parse(fs.readFileSync(full, "utf8"));
      return {
        name: d.name || f,
        file: rel(full),
        steps: (d.flow || []).map((m) => MODULE_LABELS[m.module] || m.module),
        updated: fs.statSync(full).mtime,
      };
    } catch (e) {
      return { name: f, file: rel(full), steps: [], error: e.message, updated: fs.statSync(full).mtime };
    }
  });
}

// ---- Flowbase AI designer templates ---------------------------------------
function readFlowbaseTemplates() {
  const file = path.join(ROOT, "workflow-platform", "lib", "templates.ts");
  if (!fs.existsSync(file)) return [];
  const src = fs.readFileSync(file, "utf8");
  // Each template is an object with id, name, description and a steps array.
  const blocks = src.split(/\n\s*\{\s*\n?\s*id:/).slice(1);
  return blocks.map((b) => {
    const id = (/^\s*"?([\w-]+)"?/.exec(b) || [])[1] || "";
    const name = (/name:\s*"([^"]+)"/.exec(b) || [])[1] || id;
    const description = (/description:\s*"([^"]+)"/.exec(b) || [])[1] || "";
    const stepTypes = [...b.matchAll(/\{\s*type:\s*"([\w.]+)"/g)].map((m) => m[1]);
    return { id, name, description, steps: stepTypes, ai: stepTypes.some((t) => t.startsWith("design.")) };
  }).filter((t) => t.name);
}

// ---- Creatives produced by the agent --------------------------------------
function readExports() {
  const dir = path.join(ROOT, "exports");
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      // Scratch folders named work-* hold build inputs and checks, not deliverables.
      if (e.isDirectory()) { if (!/^work-/i.test(e.name)) walk(full); }
      else if (/\.(pptx|png|jpg|webp|svg)$/i.test(e.name)) {
        const st = fs.statSync(full);
        out.push({ name: e.name, file: rel(full), type: path.extname(e.name).slice(1).toUpperCase(), size: st.size, updated: st.mtime });
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out.sort((a, b) => b.updated - a.updated);
}

const blueprints = readBlueprints();
const templates = readFlowbaseTemplates();
const aiTemplates = templates.filter((t) => t.ai);
const creatives = readExports();
const pptx = creatives.filter((c) => c.type === "PPTX");
const previews = creatives.filter((c) => c.type === "PNG" || c.type === "JPG" || c.type === "WEBP");
const fmt = (d) => new Date(d).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1024) + " KB");
const built = new Date();

const blueprintCards = blueprints.map((b) => `
  <article class="card">
    <h3>${esc(b.name)}</h3>
    <p class="muted">${esc(b.file)} · ${b.steps.length} steps · updated ${fmt(b.updated)}</p>
    ${b.error ? `<p class="err">Could not read: ${esc(b.error)}</p>` : ""}
    <ol class="flow">${b.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
  </article>`).join("") || `<p class="muted">No Make blueprints found in make/.</p>`;

const templateRows = aiTemplates.map((t) => `
  <tr><td>${esc(t.name)}</td><td class="muted">${esc(t.description)}</td><td>${t.steps.length}</td><td>${esc(t.steps.join(" → "))}</td></tr>`).join("")
  || `<tr><td colspan="4" class="muted">No AI designer templates found.</td></tr>`;

const pptxRows = pptx.map((c) => `
  <tr><td>${esc(c.name)}</td><td>${kb(c.size)}</td><td>${fmt(c.updated)}</td><td><a href="../${esc(c.file)}">Open file</a></td></tr>`).join("")
  || `<tr><td colspan="4" class="muted">No Canva PPTX files yet.</td></tr>`;

const previewGrid = previews.slice(0, 24).map((c) => `
  <figure><img src="../${esc(c.file)}" alt="${esc(c.name)}" loading="lazy"><figcaption>${esc(c.name)}</figcaption></figure>`).join("")
  || `<p class="muted">No preview images yet.</p>`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AI Canva Agent: workflow dashboard</title>
<style>
  :root { --ink:#1d1a16; --muted:#6b6459; --line:#e6dfd3; --bg:#faf7f2; --card:#fff; --gold:#b8862b; --ok:#2f7d4f; --err:#a33a2a; }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.5 system-ui, "Segoe UI", Arial, sans-serif; color:var(--ink); background:var(--bg); }
  header { padding:28px 40px; background:var(--ink); color:#fff; display:flex; justify-content:space-between; align-items:flex-end; gap:20px; flex-wrap:wrap; }
  header h1 { margin:0; font-size:24px; letter-spacing:.2px; }
  header p { margin:4px 0 0; color:#cfc6b6; }
  main { padding:28px 40px 60px; max-width:1280px; margin:0 auto; }
  section { margin-bottom:36px; }
  h2 { font-size:18px; margin:0 0 14px; padding-bottom:8px; border-bottom:2px solid var(--gold); display:inline-block; }
  .stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:14px; margin-bottom:34px; }
  .stat { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px 18px; }
  .stat b { display:block; font-size:26px; }
  .stat span { color:var(--muted); font-size:13px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px 20px; }
  .card h3 { margin:0 0 4px; font-size:16px; }
  .flow { margin:12px 0 0; padding-left:20px; }
  .flow li { margin:3px 0; }
  table { width:100%; border-collapse:collapse; background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
  th, td { text-align:left; padding:10px 14px; border-bottom:1px solid var(--line); vertical-align:top; font-size:14px; }
  th { background:#f3eee5; font-weight:600; }
  tr:last-child td { border-bottom:0; }
  .muted { color:var(--muted); }
  .err { color:var(--err); }
  .gallery { display:grid; grid-template-columns:repeat(auto-fill, minmax(180px, 1fr)); gap:14px; }
  figure { margin:0; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:8px; }
  figure img { width:100%; height:160px; object-fit:contain; background:#f3eee5; border-radius:6px; }
  figcaption { font-size:12px; color:var(--muted); margin-top:6px; word-break:break-all; }
  a { color:#8a5f14; }
  footer { color:var(--muted); font-size:12px; padding:0 40px 30px; max-width:1280px; margin:0 auto; }
</style>
</head>
<body>
<header>
  <div>
    <h1>AI Canva Agent: workflow dashboard</h1>
    <p>Blueprints, templates and creatives for the AI graphic designer workflow</p>
  </div>
  <p>Built ${fmt(built)}</p>
</header>
<main>
  <div class="stats">
    <div class="stat"><b>${blueprints.length}</b><span>Make blueprints</span></div>
    <div class="stat"><b>${aiTemplates.length}</b><span>AI designer templates</span></div>
    <div class="stat"><b>${pptx.length}</b><span>Canva PPTX files</span></div>
    <div class="stat"><b>${previews.length}</b><span>Preview images</span></div>
  </div>

  <section>
    <h2>Make scenarios</h2>
    <div class="grid">${blueprintCards}</div>
  </section>

  <section>
    <h2>AI designer templates (Flowbase)</h2>
    <table>
      <thead><tr><th>Template</th><th>What it does</th><th>Steps</th><th>Flow</th></tr></thead>
      <tbody>${templateRows}</tbody>
    </table>
  </section>

  <section>
    <h2>Canva deliverables</h2>
    <table>
      <thead><tr><th>File</th><th>Size</th><th>Updated</th><th></th></tr></thead>
      <tbody>${pptxRows}</tbody>
    </table>
  </section>

  <section>
    <h2>Previews</h2>
    <div class="gallery">${previewGrid}</div>
  </section>
</main>
<footer>Generated by dashboard/build.mjs from the project folders. Run <code>node dashboard/build.mjs</code> after changing a blueprint, template or export.</footer>
</body>
</html>
`;

fs.writeFileSync(OUT, html, "utf8");
console.log(`Wrote ${rel(OUT)}: ${blueprints.length} blueprints, ${aiTemplates.length} AI templates, ${pptx.length} PPTX, ${previews.length} previews`);
