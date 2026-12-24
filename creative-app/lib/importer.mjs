// Imports a finished creative (for example one made in ChatGPT): reads its text with the text AI,
// removes the text from the picture, and rebuilds the text as editable layers over the cleaned picture.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { analyseText } from "./providers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.join(here, "image_tools.py");
const ROLES = new Set(["headline", "subtext", "cta", "brand", "offer", "disclaimer", "other"]);
const ALIGN = new Set(["left", "center", "right"]);

function py(args) {
  return new Promise((resolve, reject) => {
    execFile("python", [TOOLS, ...args], { timeout: 120000, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      if (err) return reject(new Error("Image step failed: " + (stderr || err.message).trim().slice(0, 300)));
      try { resolve(JSON.parse(stdout.trim().split("\n").pop())); } catch (_) { resolve({}); }
    });
  });
}

const hex = (v) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : "#1D1A16");
const unit = (v) => Math.max(0, Math.min(1, Number(v) || 0));

// Turns the AI's list into pixel boxes and text layers for an image of width W and height H.
export function textLayers(texts, W, H, brand) {
  const layers = [];
  texts.forEach((t, i) => {
    const text = String(t.text ?? "").trim();
    if (!text) return;
    const x = unit(t.x), y = unit(t.y), w = unit(t.w), h = unit(t.h);
    if (w <= 0 || h <= 0) return;
    const lines = Math.max(1, Math.min(10, Math.round(Number(t.lines) || text.split("\n").length)));
    // A line of text is about 1.12 times its font size tall.
    const size = Math.max(8, Math.round((h * H) / (lines * 1.12)));
    const role = ROLES.has(t.role) ? t.role : "other";
    layers.push({
      id: `t${i + 1}`,
      type: "text",
      name: `${role[0].toUpperCase()}${role.slice(1)}: ${text.slice(0, 24)}`,
      x: Math.round(x * W),
      y: Math.round(y * H),
      w: Math.min(W, Math.round(w * W * 1.06)),
      h: Math.round(h * H * 1.08),
      text: text.replace(/\\n/g, "\n"),
      size,
      bold: !!t.bold,
      italic: !!t.italic,
      color: hex(t.color),
      align: ALIGN.has(t.align) ? t.align : "left",
      valign: "top",
      font: brand.font || "Arial",
    });
  });
  return layers;
}

// Imports one image. Returns the new creative document and a note for the user.
export async function importImage({ dataDir, bytes, ext, analyse, provider, model, key, brand, fetchImpl, store }) {
  const work = path.join(dataDir, "tmp", crypto.randomBytes(6).toString("hex"));
  fs.mkdirSync(work, { recursive: true });
  const src = path.join(work, `in.${ext}`);
  fs.writeFileSync(src, bytes);
  try {
    const { width, height } = await py(["info", src]);
    if (!width || !height) throw new Error("That file is not an image this app can read.");
    if (width * height > 60e6) throw new Error("That image is too large to import.");

    let texts = [];
    let note = null;
    if (analyse && key) {
      try {
        const vision = path.join(work, "vision.jpg");
        await py(["vision", src, vision]);
        const b64 = fs.readFileSync(vision).toString("base64");
        texts = await analyseText({ provider, model, key, imageB64: b64, fetchImpl });
      } catch (err) {
        note = `Could not read the text in this image (${err.message}). The picture was imported as one layer; add text with "+ Text".`;
        texts = [];
      }
    } else if (analyse) {
      note = "No text key is saved for the text provider, so the picture was imported as one layer. Add a key in Settings and import again to rebuild the text.";
    }

    const boxes = path.join(work, "boxes.json");
    const pxBoxes = texts.filter((t) => t.text && Number(t.w) > 0 && Number(t.h) > 0).map((t) => ({
      x: Math.max(0, unit(t.x) * width - 4),
      y: Math.max(0, unit(t.y) * height - 4),
      w: unit(t.w) * width + 8,
      h: unit(t.h) * height + 8,
    }));
    fs.writeFileSync(boxes, JSON.stringify(pxBoxes));
    const cleaned = path.join(work, "clean.png");
    await py(["clean", src, boxes, cleaned]);

    const layers = textLayers(texts, width, height, brand);
    const headline = layers.find((l) => /^Headline/.test(l.name))?.text || layers[0]?.text || "Imported creative";
    const doc = store.createImported({
      title: headline.split("\n")[0].slice(0, 120),
      width,
      height,
      brand,
      layers,
      background: cleaned,
      brief: { topic: "Imported creative", format: "imported" },
    });
    return { creative: doc, imageNote: note };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
