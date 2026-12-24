// Google Gemini image generation and editing ("Nano Banana" models) via generateContent.
// Docs: https://ai.google.dev/gemini-api/docs/image-generation
// One call returns one image, so several versions are made with parallel calls.

import { DEFAULT_GEMINI_MODEL } from "./options";

export interface GeminiImageOptions {
  apiKey: string;
  model?: string;
  prompt: string;
  aspectRatio?: string; // "1:1", "4:5", "9:16", "16:9", … or "" for automatic
  imageSize?: string; // "1K" | "2K" | "4K" (not for every model)
  transparent?: boolean; // Nano Banana 3 only
  images?: { mimeType: string; data: string }[]; // base64 input photos (max 14)
  n?: number;
}

// Models that accept imageSize (gemini-3.1-flash-lite-image does not list it).
const SIZED = new Set(["gemini-nano-banana-3", "gemini-nano-banana-2.1", "gemini-3.1-flash-image", "gemini-3-pro-image"]);
// Models with the short list of aspect ratios.
const FEW_RATIOS = new Set(["gemini-3-pro-image"]);
const COMMON_RATIOS = new Set(["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"]);

async function once(o: GeminiImageOptions, model: string): Promise<Buffer> {
  const imageConfig: Record<string, string> = {};
  if (o.aspectRatio && (!FEW_RATIOS.has(model) || COMMON_RATIOS.has(o.aspectRatio))) imageConfig.aspectRatio = o.aspectRatio;
  if (o.imageSize && SIZED.has(model)) imageConfig.imageSize = o.imageSize;
  if (o.transparent) imageConfig.background = "TRANSPARENT";

  const parts: unknown[] = [{ text: o.prompt }, ...(o.images ?? []).slice(0, 14).map((i) => ({ inline_data: { mime_type: i.mimeType, data: i.data } }))];
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": o.apiKey.trim(), "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { responseModalities: ["IMAGE"], ...(Object.keys(imageConfig).length ? { imageConfig } : {}) },
    }),
    signal: AbortSignal.timeout(300_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg: string = data?.error?.message ?? res.statusText;
    const status: string = data?.error?.status ?? "";
    if (res.status === 400 && /api key not valid|API_KEY_INVALID/i.test(msg)) throw new Error("Gemini: the API key is wrong. Check your Google Gemini connection.");
    if (res.status === 403 || status === "PERMISSION_DENIED") throw new Error(`Gemini: this key may not use ${model} (${msg}). Image models usually need billing turned on for the Google AI Studio project.`);
    if (res.status === 404) throw new Error(`Gemini: the model "${model}" was not found. Pick another model in this module.`);
    if (res.status === 429) throw new Error(`Gemini: rate limit or quota reached (${msg}). Wait a minute, or turn on billing in Google AI Studio.`);
    throw new Error(`Gemini error ${res.status}: ${msg}`);
  }
  const cand = data.candidates?.[0];
  const img = (cand?.content?.parts ?? []).filter((p: any) => !p.thought && (p.inlineData?.data || p.inline_data?.data)).pop();
  if (!img) {
    const why = data.promptFeedback?.blockReason || cand?.finishReason;
    const said = (cand?.content?.parts ?? []).map((p: any) => p.text).filter(Boolean).join(" ").slice(0, 300);
    if (why && why !== "STOP") throw new Error(`Gemini did not make the image (${why}). Usually a safety filter: change the description and try again.${said ? " It said: " + said : ""}`);
    throw new Error(`Gemini returned no image.${said ? " It said: " + said : ""}`);
  }
  return Buffer.from((img.inlineData ?? img.inline_data).data, "base64");
}

export async function geminiImages(o: GeminiImageOptions): Promise<Buffer[]> {
  if (!o.prompt?.trim()) throw new Error("The image description (prompt) is empty.");
  // Only Nano Banana 3 can make transparent backgrounds, so use it for those.
  const model = o.transparent ? "gemini-nano-banana-3" : o.model || DEFAULT_GEMINI_MODEL;
  const n = Math.max(1, Math.min(4, Number(o.n) || 1));
  return Promise.all(Array.from({ length: n }, () => once(o, model)));
}
