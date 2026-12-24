// Creatives: stored as a layered document (background photo + editable text and shape layers).
// The same document renders in the browser editor and exports to an editable PPTX.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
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
const NS = "creatives";
const FILE_NAMES = ["bg.png", "creative.pptx"];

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

const unknown = () => Object.assign(new Error("Unknown creative."), { status: 404 });
const checkId = (id) => {
  if (!/^[a-f0-9]{12}$/.test(id)) throw unknown();
  return id;
};
const filePath = (id, name) => `creatives/${checkId(id)}/${name}`;

export function createStore(storage, py) {
  const read = async (id) => {
    const doc = await storage.getDoc(NS, checkId(id));
    if (!doc) throw unknown();
    return doc;
  };
  const write = async (doc) => {
    doc.updatedAt = new Date().toISOString();
    await storage.setDoc(NS, doc.id, doc);
    return doc;
  };
  const newId = () => crypto.randomBytes(6).toString("hex");

  return {
    async list() {
      const docs = (await storage.listDocs(NS)).map((x) => x.value);
      return docs
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .map((d) => ({ id: d.id, title: d.title, format: d.format, createdAt: d.createdAt, updatedAt: d.updatedAt, hasBackground: !!d.hasBackground }));
    },
    get: read,

    // Creates the record and its layers from copy and a background image.
    async create({ brief, format, copy, brand, background }) {
      const id = newId();
      if (background) await storage.putFile(filePath(id, "bg.png"), background, "image/png");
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
    async createImported({ title, width, height, brand, layers, background, brief }) {
      const id = newId();
      await storage.putFile(filePath(id, "bg.png"), background, "image/png");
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

    async save(id, patch) {
      const doc = await read(id);
      if (Array.isArray(patch.layers)) doc.layers = patch.layers.map(sanitiseLayer);
      if (typeof patch.title === "string") doc.title = patch.title.slice(0, 120);
      return write(doc);
    },

    async setBackground(id, png) {
      const doc = await read(id);
      await storage.putFile(filePath(id, "bg.png"), png, "image/png");
      doc.hasBackground = true;
      return write(doc);
    },

    // A stored file of a creative, or null. Only the names in FILE_NAMES can be read.
    async readFile(id, name) {
      if (!FILE_NAMES.includes(name)) return null;
      return storage.getFile(filePath(id, name));
    },

    // Writes an editable PowerPoint file (one slide, text and shapes as separate objects).
    async exportPptx(id) {
      const doc = await read(id);
      const bg = await storage.getFile(filePath(id, 'bg.png'));
      // A photo layer is only exported when a photo exists; otherwise the slide keeps the brand panel.
      const job = { format: doc.format, layers: doc.layers };
      const bytes = await py.pptx(job, bg);
      await storage.putFile(filePath(id, 'creative.pptx'), bytes, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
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
