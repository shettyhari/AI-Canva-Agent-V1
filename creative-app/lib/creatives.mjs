// Creatives: stored as a layered document (background photo + editable text and shape layers).
// The same document renders in the browser editor and exports to an editable PPTX.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

export const FORMATS = {
  square: { label: "Square 1080×1080", w: 1080, h: 1080 },
  portrait: { label: "Portrait 1080×1350", w: 1080, h: 1350 },
  story: { label: "Story 1080×1920", w: 1080, h: 1920 },
  landscape: { label: "Landscape 1600×900", w: 1600, h: 900 },
};

export const DEFAULT_BRAND = {
  name: "Your Brand",
  primary: "#B8862B",
  ink: "#1D1A16",
  panel: "#FFF5E6",
  onPrimary: "#1D1A16",
  font: "Arial",
};

const here = path.dirname(fileURLToPath(import.meta.url));
const EXPORTER = path.join(here, "..", "export_pptx.py");

export function defaultLayers(copy, W, H, brand) {
  const px = (v) => Math.round(v);
  return [
    { id: "bg", type: "image", name: "Background photo", x: 0, y: 0, w: W, h: H, src: "bg.png" },
    { id: "panel", type: "shape", name: "Headline panel", x: px(W * 0.06), y: px(H * 0.07), w: px(W * 0.88), h: px(H * 0.34), fill: brand.panel, radius: 0.06 },
    { id: "brand", type: "text", name: "Brand name", x: px(W * 0.1), y: px(H * 0.1), w: px(W * 0.8), h: px(W * 0.05), text: brand.name.toUpperCase(), size: px(W * 0.034), bold: true, color: brand.primary, align: "left", font: brand.font },
    { id: "headline", type: "text", name: "Headline", x: px(W * 0.1), y: px(H * 0.17), w: px(W * 0.8), h: px(H * 0.16), text: copy.headline, size: px(W * 0.062), bold: true, color: brand.ink, align: "left", font: brand.font, valign: "top" },
    { id: "subtext", type: "text", name: "Subtext", x: px(W * 0.1), y: px(H * 0.33), w: px(W * 0.8), h: px(H * 0.1), text: copy.subtext, size: px(W * 0.03), color: brand.ink, align: "left", font: brand.font, valign: "top" },
    { id: "cta-bg", type: "shape", name: "Button", x: px(W * 0.1), y: px(H * 0.8), w: px(W * 0.36), h: px(H * 0.085), fill: brand.primary, radius: 0.5 },
    { id: "cta", type: "text", name: "Button text", x: px(W * 0.1), y: px(H * 0.8), w: px(W * 0.36), h: px(H * 0.085), text: copy.cta, size: px(W * 0.032), bold: true, color: brand.onPrimary, align: "center", font: brand.font, valign: "middle" },
  ];
}

export function createStore(dataDir) {
  const root = path.join(dataDir, "creatives");
  fs.mkdirSync(root, { recursive: true });

  const unknown = () => Object.assign(new Error("Unknown creative."), { status: 404 });
  const dirOf = (id) => {
    if (!/^[a-f0-9]{12}$/.test(id)) throw unknown();
    return path.join(root, id);
  };
  const read = (id) => {
    const file = path.join(dirOf(id), "creative.json");
    if (!fs.existsSync(file)) throw unknown();
    return JSON.parse(fs.readFileSync(file, "utf8"));
  };
  const write = (doc) => {
    doc.updatedAt = new Date().toISOString();
    fs.writeFileSync(path.join(dirOf(doc.id), "creative.json"), JSON.stringify(doc, null, 2));
    return doc;
  };

  return {
    root,
    list() {
      return fs.readdirSync(root)
        .filter((d) => fs.existsSync(path.join(root, d, "creative.json")))
        .map((d) => read(d))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .map((d) => ({ id: d.id, title: d.title, format: d.format, createdAt: d.createdAt, updatedAt: d.updatedAt, hasBackground: !!d.hasBackground }));
    },
    get: read,
    // Creates the record and its layers from copy and a background image.
    create({ brief, format, copy, brand, background }) {
      const id = crypto.randomBytes(6).toString("hex");
      const dir = dirOf(id);
      fs.mkdirSync(dir, { recursive: true });
      if (background) fs.writeFileSync(path.join(dir, "bg.png"), background);
      const f = FORMATS[format] || FORMATS.square;
      const now = new Date().toISOString();
      return write({
        id,
        title: copy.headline,
        createdAt: now,
        brief,
        copy,
        brand,
        format: { key: FORMATS[format] ? format : "square", w: f.w, h: f.h },
        hasBackground: !!background,
        layers: defaultLayers(copy, f.w, f.h, brand),
      });
    },
    // Creates a record from an imported image: a cleaned photo plus text layers read from it.
    createImported({ title, width, height, brand, layers, background, brief }) {
      const id = crypto.randomBytes(6).toString("hex");
      const dir = dirOf(id);
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(background, path.join(dir, "bg.png"));
      const now = new Date().toISOString();
      return write({
        id,
        title: String(title || "Imported creative").slice(0, 120),
        createdAt: now,
        brief,
        copy: { headline: title || "", subtext: "", cta: "", imagePrompt: "" },
        brand,
        format: { key: "imported", w: width, h: height },
        hasBackground: true,
        layers: [{ id: "bg", type: "image", name: "Background photo (text removed)", x: 0, y: 0, w: width, h: height, src: "bg.png" }, ...layers.map(sanitiseLayer)],
      });
    },
    save(id, patch) {
      const doc = read(id);
      if (Array.isArray(patch.layers)) doc.layers = patch.layers.map(sanitiseLayer);
      if (typeof patch.title === "string") doc.title = patch.title.slice(0, 120);
      return write(doc);
    },
    setBackground(id, png) {
      const doc = read(id);
      fs.writeFileSync(path.join(dirOf(id), "bg.png"), png);
      doc.hasBackground = true;
      return write(doc);
    },
    backgroundPath(id) {
      const p = path.join(dirOf(id), "bg.png");
      return fs.existsSync(p) ? p : null;
    },
    fileIn(id, name) {
      const p = path.join(dirOf(id), name);
      return fs.existsSync(p) ? p : null;
    },
    // Writes an editable PowerPoint file (one slide, text and shapes as separate objects).
    exportPptx(id) {
      const doc = read(id);
      const dir = dirOf(id);
      const bg = path.join(dir, "bg.png");
      const job = {
        format: doc.format,
        // A photo layer is only exported when a photo exists; otherwise the slide keeps the brand panel.
        layers: doc.layers
          .filter((L) => L.type !== "image" || fs.existsSync(bg))
          .map((L) => (L.type === "image" ? { ...L, src: bg } : L)),
      };
      const jobFile = path.join(dir, "export.json");
      fs.writeFileSync(jobFile, JSON.stringify(job));
      const out = path.join(dir, "creative.pptx");
      return new Promise((resolve, reject) => {
        execFile("python", [EXPORTER, jobFile, out], { timeout: 120000 }, (err, _stdout, stderr) => {
          if (err) return reject(new Error("PowerPoint export failed: " + (stderr || err.message).trim().slice(0, 400)));
          resolve(out);
        });
      });
    },
  };
}

const NUM = ["x", "y", "w", "h", "size", "radius"];
export function sanitiseLayer(L) {
  const out = { id: String(L.id).slice(0, 40), type: L.type, name: String(L.name || L.id).slice(0, 80) };
  if (!["text", "shape", "image"].includes(L.type)) throw Object.assign(new Error("Unknown layer type."), { status: 400 });
  for (const k of NUM) if (L[k] !== undefined) out[k] = Math.max(0, Math.min(4000, Number(L[k]) || 0));
  if (L.type === "text") {
    out.text = String(L.text ?? "").slice(0, 2000);
    out.bold = !!L.bold;
    out.italic = !!L.italic;
    out.color = hex(L.color, "#000000");
    out.align = ["left", "center", "right"].includes(L.align) ? L.align : "left";
    out.valign = ["top", "middle", "bottom"].includes(L.valign) ? L.valign : "top";
    out.font = String(L.font || "Arial").replace(/[^A-Za-z0-9 \-]/g, "").slice(0, 40) || "Arial";
  }
  if (L.type === "shape") out.fill = hex(L.fill, "#000000");
  if (L.type === "image") out.src = "bg.png";
  if (L.hidden) out.hidden = true;
  return out;
}
function hex(v, fallback) {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}
