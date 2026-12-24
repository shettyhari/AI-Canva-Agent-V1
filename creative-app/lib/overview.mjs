// Reads the project folders for the dashboard: Make blueprints, Flowbase design templates, and exports.
import fs from "node:fs";
import path from "node:path";

const MODULE_LABELS = {
  "gateway:CustomWebHook": "Receive request (webhook)",
  "gateway:WebhookRespond": "Send response",
  "util:SetVariables": "Set variables",
  "json:TransformToJSON": "Build JSON",
  "json:ParseJSON": "Parse AI reply",
  "http:ActionSendData": "Call AI / Telegram API",
  "builtin:BasicRouter": "Route by message type",
};

export function loadOverview(projectRoot) {
  return {
    blueprints: readBlueprints(projectRoot),
    templates: readTemplates(projectRoot),
    exports: readExports(projectRoot),
  };
}

function readBlueprints(root) {
  const dir = path.join(root, "make");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".blueprint.json")).map((f) => {
    const full = path.join(dir, f);
    try {
      const d = JSON.parse(fs.readFileSync(full, "utf8"));
      return { name: d.name || f, file: rel(root, full), steps: (d.flow || []).map((m) => MODULE_LABELS[m.module] || m.module) };
    } catch (e) {
      return { name: f, file: rel(root, full), steps: [], error: e.message };
    }
  });
}

// Only templates that use design steps (the AI graphic designer workflow).
function readTemplates(root) {
  const file = path.join(root, "workflow-platform", "lib", "templates.ts");
  if (!fs.existsSync(file)) return [];
  const src = fs.readFileSync(file, "utf8");
  return src.split(/\n\s*\{\s*\n?\s*id:/).slice(1).map((b) => {
    const name = (/name:\s*"([^"]+)"/.exec(b) || [])[1] || "";
    const description = (/description:\s*"([^"]+)"/.exec(b) || [])[1] || "";
    const steps = [...b.matchAll(/\{\s*type:\s*"([\w.]+)"/g)].map((m) => m[1]);
    return { name, description, steps };
  }).filter((t) => t.name && t.steps.some((s) => s.startsWith("design.")));
}

function readExports(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!/^work-/i.test(e.name)) walk(full); }
      else if (/\.(pptx|png|jpg|webp)$/i.test(e.name)) {
        const st = fs.statSync(full);
        out.push({ name: e.name, file: rel(root, full), type: path.extname(e.name).slice(1).toUpperCase(), size: st.size, updated: st.mtime.toISOString() });
      }
    }
  };
  const dir = path.join(root, "exports");
  if (fs.existsSync(dir)) walk(dir);
  return out.sort((a, b) => (a.updated < b.updated ? 1 : -1));
}

const rel = (root, p) => path.relative(root, p).split(path.sep).join("/");
