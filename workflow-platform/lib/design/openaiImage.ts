// OpenAI image generation and editing (GPT Image models). Images come back as base64.
// Docs: https://developers.openai.com/api/reference/resources/images

import { DEFAULT_IMAGE_MODEL } from "./options";

export interface ImageOptions {
  apiKey: string;
  model?: string;
  prompt: string;
  size?: string; // auto | 1024x1024 | 1536x1024 | 1024x1536
  quality?: string; // auto | low | medium | high
  background?: string; // auto | opaque | transparent
  n?: number;
}

/** The newest gpt-image model the key can use. */
async function bestImageModel(apiKey: string): Promise<string | undefined> {
  try {
    const r = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${apiKey.trim()}` } });
    const ids: string[] = ((await r.json())?.data ?? []).map((m: any) => String(m.id)).filter((id: string) => id.startsWith("gpt-image"));
    const v = (id: string) => parseFloat(id.replace("gpt-image-", "")) || 0;
    return ids.sort((x, y) => v(y) - v(x) || x.length - y.length)[0];
  } catch {
    return undefined;
  }
}

async function post(path: string, apiKey: string, body: any, retried = false): Promise<Buffer[]> {
  const res = await fetch(`https://api.openai.com/v1/images/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey.trim()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000), // high-quality images can take a couple of minutes
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg: string = data?.error?.message ?? res.statusText;
    if (!retried && (res.status === 404 || /(invalid model|model .*(does not exist|not found|not supported))/i.test(msg))) {
      const best = await bestImageModel(apiKey);
      if (best && best !== body.model) return post(path, apiKey, { ...body, model: best }, true);
    }
    if (res.status === 401) throw new Error("OpenAI: the API key is wrong. Check your OpenAI connection.");
    if (res.status === 429) throw new Error(`OpenAI: rate limit or no credit left (${msg}). Check Billing in your OpenAI account.`);
    if (/verif/i.test(msg)) throw new Error(`OpenAI: ${msg} (Image models need 'API Organization Verification' in your OpenAI settings.)`);
    if (data?.error?.code === "moderation_blocked" || /safety|moderation/i.test(msg)) throw new Error(`OpenAI refused this image for safety reasons: ${msg}`);
    throw new Error(`OpenAI error ${res.status}: ${msg}`);
  }
  const imgs = (data.data ?? []).map((d: any) => d.b64_json).filter(Boolean);
  if (!imgs.length) throw new Error("OpenAI returned no image.");
  return imgs.map((b: string) => Buffer.from(b, "base64"));
}

function common(o: ImageOptions) {

  return {
    model: o.model || DEFAULT_IMAGE_MODEL,
    prompt: o.prompt,
    n: Math.max(1, Math.min(4, Number(o.n) || 1)),
    ...(o.size && o.size !== "auto" ? { size: o.size } : {}),
    ...(o.quality && o.quality !== "auto" ? { quality: o.quality } : {}),
    ...(o.background && o.background !== "auto" ? { background: o.background } : {}),
    output_format: "png", // PNG keeps transparency and works everywhere (designs, Slack, WhatsApp)
  };
}

export function generateImage(o: ImageOptions): Promise<Buffer[]> {
  if (!o.prompt?.trim()) throw new Error("The image description (prompt) is empty.");
  return post("generations", o.apiKey, common(o));
}

/** Edit with 1–16 input images given as data: URLs or public links. */
export function editImage(o: ImageOptions & { images: string[] }): Promise<Buffer[]> {
  if (!o.prompt?.trim()) throw new Error("Describe the change in the prompt.");
  return post("edits", o.apiKey, { ...common(o), images: o.images.slice(0, 16).map((image_url) => ({ image_url })) });
}
