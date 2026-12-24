import type { ExecCtx, Executor } from "../engine/runner";
import { geminiImages } from "../design/geminiImage";
import { editImage, generateImage } from "../design/openaiImage";
import { GEMINI_MODELS, OPENAI_IMAGE_MODELS, SHAPES, shapeOf } from "../design/options";
import { AD_SET, renderDesign, type Brand } from "../design/render";
import { loadImage, saveFile, toDataUrl } from "../files";
import type { Item } from "../types";

type P = Record<string, any>;

function eachItem(fn: (ctx: ExecCtx, p: P, item: Item) => Promise<Item[]>): Executor {
  return async (ctx) => {
    const out: Item[] = [];
    const items = ctx.items.length ? ctx.items : [{}];
    for (let i = 0; i < items.length; i++) out.push(...(await fn(ctx, ctx.params(i), items[i])));
    return { main: out };
  };
}

export interface ImageEngine { kind: "gemini" | "openai"; apiKey: string }

/** The image engine comes from the connection: Google Gemini or OpenAI. */
export function imageEngine(ctx: ExecCtx, id: string): ImageEngine {
  const c = ctx.credential(id);
  if (!c?.data?.apiKey) throw new Error("Select your Google Gemini or OpenAI connection in this module (add it on the Connections page first).");
  if (c.type !== "gemini" && c.type !== "openai") throw new Error("Pick a Google Gemini or OpenAI connection for images.");
  return { kind: c.type, apiKey: c.data.apiKey };
}

/** "a.png, b.png" or a list → loaded image files. */
async function inputImages(v: unknown) {
  const list = (Array.isArray(v) ? v : String(v ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean);
  if (!list.length) throw new Error("No photo given. Put an image link in 'Photo', e.g. {{ $json.imageUrl }}.");
  return Promise.all(list.map((s) => loadImage(s)));
}

const isModel = (list: { value: string }[], m?: string) => !!m && list.some((x) => x.value === m);

const PROMPTS = {
  removeBackground:
    "Remove the background completely and keep only the main subject, unchanged: same shape, colours, details, text and proportions. Output the subject on a transparent background.",
  replaceBackground: (scene: string) =>
    `Keep the main subject exactly as it is (same shape, colours, details, text, proportions and lighting direction) and replace only the background with: ${scene}. Make the light and shadows on the subject match the new background so it looks like one real photo.`,
};

/** Make or edit images with Gemini or OpenAI; each result is stored and gets a link. */
export async function makeImages(
  engine: ImageEngine,
  p: { operation?: string; prompt?: string; scene?: string; imageUrl?: unknown; size?: string; quality?: string; background?: string; count?: number; model?: string },
) {
  const op = p.operation || "generate";
  let prompt = String(p.prompt ?? "");
  if (op === "removeBackground") prompt = PROMPTS.removeBackground;
  if (op === "replaceBackground") {
    if (!String(p.scene ?? "").trim()) throw new Error("Describe the new background in 'New background'.");
    prompt = PROMPTS.replaceBackground(String(p.scene));
  }
  const transparent = op === "removeBackground" || (op !== "replaceBackground" && p.background === "transparent");
  const files = op === "generate" ? [] : await inputImages(p.imageUrl);
  if (op === "edit" && !prompt.trim()) throw new Error("Describe the change in the prompt.");
  const shape = SHAPES[shapeOf(p.size)];

  let bufs: Buffer[];
  if (engine.kind === "gemini") {
    bufs = await geminiImages({
      apiKey: engine.apiKey,
      model: isModel(GEMINI_MODELS, p.model) ? p.model : undefined,
      prompt,
      aspectRatio: shape.gemini,
      imageSize: p.quality === "high" ? "2K" : "1K",
      transparent,
      images: files.map((f) => ({ mimeType: f.mimeType, data: f.buf.toString("base64") })),
      n: p.count,
    });
  } else {
    const base = { apiKey: engine.apiKey, model: isModel(OPENAI_IMAGE_MODELS, p.model) ? p.model : undefined, size: shape.openai, quality: p.quality, n: p.count, prompt };
    const background = transparent ? "transparent" : "auto";
    bufs = op === "generate" ? await generateImage({ ...base, background }) : await editImage({ ...base, background, images: files.map(toDataUrl) });
  }
  return bufs.map((b) => ({ ...saveFile(b, "image/png"), prompt, engine: engine.kind }));
}

export function brandFrom(ctx: ExecCtx, id: string | undefined): Brand {
  if (!id) return {};
  const c = ctx.credential(id);
  if (!c) throw new Error("The selected brand kit was deleted. Pick another one in this module.");
  return c.data as Brand;
}

export async function makeDesigns(brand: Brand, p: { format?: string; layout?: string; headline?: string; subtext?: string; cta?: string; eyebrow?: string; imageUrl?: string }) {
  const formats = p.format === "adset" ? AD_SET : [p.format || "square"];
  const out = [];
  for (const format of formats) {
    const r = await renderDesign({
      format,
      layout: p.layout || "overlay",
      headline: String(p.headline ?? ""),
      subtext: p.subtext,
      cta: p.cta,
      eyebrow: p.eyebrow,
      imageUrl: p.imageUrl,
      brand,
    });
    out.push({ ...saveFile(r.png, "image/png"), format, width: r.width, height: r.height });
  }
  return out;
}

export const DESIGN_EXECUTORS: Record<string, Executor> = {
  "design.aiImage": eachItem(async (ctx, p, item) => {
    const started = Date.now();
    const imgs = await makeImages(imageEngine(ctx, p.credential), p);
    ctx.log(`${imgs.length} image(s) in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    // Keep the incoming fields (headline, product…) so later modules can still use them.
    return imgs.map((img, version) => ({ ...item, ...img, version: version + 1 }));
  }),

  "design.brand": eachItem(async (ctx, p, item) => {
    const designs = await makeDesigns(brandFrom(ctx, p.credential), p);
    ctx.log(designs.map((d) => `${d.format} ${d.width}×${d.height}`).join(", "));
    return designs.map((d) => ({ ...item, sourceImageUrl: p.imageUrl || undefined, ...d, headline: p.headline }));
  }),
};
