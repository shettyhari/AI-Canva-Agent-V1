// Calls to the AI providers. The key is passed in by the server; it is never logged or returned.
// Every function takes fetchImpl so tests can run without contacting a paid service.

export const TEXT_PROVIDERS = {
  anthropic: { label: "Anthropic (Claude)", defaultModel: "claude-sonnet-5-6" },
  openai: { label: "OpenAI (GPT)", defaultModel: "gpt-4o-mini" },
};

export const IMAGE_PROVIDERS = {
  openai: { label: "OpenAI Images", defaultModel: "gpt-image-1" },
  gemini: { label: "Google Gemini (image)", defaultModel: "gemini-2.5-flash-image" },
};

const IMAGE_SIZES = {
  square: "1024x1024",
  portrait: "1024x1536",
  story: "1024x1536",
  landscape: "1536x1024",
};

export const COPY_SYSTEM =
  "You are a senior creative director and copywriter. Write one finished social media advert. " +
  "Reply with JSON only, with these keys: headline (max 6 words), subtext (max 14 words), " +
  "cta (2-3 words), caption (social caption with 2-3 hashtags), imagePrompt (a detailed photo brief " +
  "for an image AI: subject, setting, light, colours, mood, camera angle; leave calm empty space for text; " +
  "no words or logos in the photo).";

async function call(fetchImpl, url, init, label) {
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (_) { /* keep raw text below */ }
  if (!res.ok) {
    const msg = (body && (body.error?.message || body.error)) || text.slice(0, 200);
    throw new Error(`${label} error ${res.status}: ${typeof msg === "string" ? msg : JSON.stringify(msg)}`);
  }
  return body;
}

function parseJsonReply(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("The AI did not return JSON. Try again.");
  return JSON.parse(text.slice(start, end + 1));
}

export async function generateCopy({ provider, model, key, brief, fetchImpl = fetch }) {
  const user = JSON.stringify(brief, null, 2);
  let text;
  if (provider === "anthropic") {
    const body = await call(fetchImpl, "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 1200, system: COPY_SYSTEM, messages: [{ role: "user", content: user }] }),
    }, "Anthropic");
    text = (body.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  } else if (provider === "openai") {
    const body = await call(fetchImpl, "https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: COPY_SYSTEM }, { role: "user", content: user }],
      }),
    }, "OpenAI");
    text = body.choices?.[0]?.message?.content || "";
  } else {
    throw new Error(`Unknown text provider: ${provider}`);
  }
  const copy = parseJsonReply(text);
  for (const k of ["headline", "subtext", "cta", "imagePrompt"]) {
    if (typeof copy[k] !== "string" || !copy[k].trim()) throw new Error(`The AI reply is missing "${k}".`);
  }
  return copy;
}

// Returns a PNG or JPEG Buffer for the prompt.
export async function generateImage({ provider, model, key, prompt, format, fetchImpl = fetch }) {
  const size = IMAGE_SIZES[format] || "1024x1024";
  if (provider === "openai") {
    const body = await call(fetchImpl, "https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, prompt, size, n: 1 }),
    }, "OpenAI Images");
    const b64 = body.data?.[0]?.b64_json;
    if (!b64) throw new Error("OpenAI Images returned no image.");
    return Buffer.from(b64, "base64");
  }
  if (provider === "gemini") {
    const body = await call(fetchImpl, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      }),
    }, "Gemini");
    const part = (body.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
    if (!part) throw new Error("Gemini returned no image.");
    return Buffer.from(part.inlineData.data, "base64");
  }
  throw new Error(`Unknown image provider: ${provider}`);
}

// Reads a finished creative image and returns each piece of text with its position, so it can be
// rebuilt as editable text. imageB64 is a JPEG (the caller downsizes it first).
export const ANALYSIS_SYSTEM =
  "You read a finished social media advert image and list every piece of text in it so it can be rebuilt as editable text. " +
  "Reply with JSON only, in this form: {\"texts\":[{\"text\":\"exact text; use \\\\n for line breaks\",\"x\":0.0,\"y\":0.0,\"w\":0.0,\"h\":0.0," +
  "\"lines\":1,\"bold\":true,\"italic\":false,\"align\":\"left\",\"color\":\"#RRGGBB\",\"role\":\"headline\"}]}. " +
  "x and y are the top-left corner of a tight box around the text, and w and h its size, all as fractions (0 to 1) of the image width and height. " +
  "lines is how many lines the text takes. align is left, center or right. role is headline, subtext, cta, brand, offer, disclaimer or other. " +
  "Copy the text exactly, including punctuation, currency symbols and capitals. Include small print and button labels. Do not describe the picture.";

export async function analyseText({ provider, model, key, imageB64, fetchImpl = fetch }) {
  let text;
  if (provider === "anthropic") {
    const body = await call(fetchImpl, "https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 3000,
        system: ANALYSIS_SYSTEM,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageB64 } },
            { type: "text", text: "Read this image and return the JSON." },
          ],
        }],
      }),
    }, "Anthropic");
    text = (body.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  } else if (provider === "openai") {
    const body = await call(fetchImpl, "https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: ANALYSIS_SYSTEM },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imageB64}` } },
              { type: "text", text: "Read this image and return the JSON." },
            ],
          },
        ],
      }),
    }, "OpenAI");
    text = body.choices?.[0]?.message?.content || "";
  } else {
    throw new Error("Reading text needs the Anthropic or OpenAI text provider.");
  }
  const parsed = parseJsonReply(text);
  if (!Array.isArray(parsed.texts)) throw new Error("The AI reply had no list of texts.");
  return parsed.texts;
}
