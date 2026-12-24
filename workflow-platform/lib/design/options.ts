// Choices shown in the editor for the design modules (safe to import in the browser).

export const FORMATS: Record<string, { label: string; w: number; h: number }> = {
  square: { label: "Square post 1080×1080 (Instagram, LinkedIn, Facebook)", w: 1080, h: 1080 },
  portrait: { label: "Portrait post 1080×1350 (Instagram feed)", w: 1080, h: 1350 },
  story: { label: "Story / Reel cover 1080×1920", w: 1080, h: 1920 },
  landscape: { label: "Landscape ad / link 1200×628 (Facebook, LinkedIn, X)", w: 1200, h: 628 },
  banner: { label: "Wide banner 1500×500 (X header, website)", w: 1500, h: 500 },
};
export const AD_SET = ["square", "story", "landscape"];

export const LAYOUTS = [
  { label: "Photo with text overlay", value: "overlay" },
  { label: "Split: photo + colour panel", value: "split" },
  { label: "Bold colour (photo optional)", value: "bold" },
  { label: "Minimal / quote", value: "minimal" },
];

export const GEMINI_MODELS = [
  { label: "Gemini · Nano Banana 3 (best, newest)", value: "gemini-nano-banana-3" },
  { label: "Gemini · Nano Banana 2.1", value: "gemini-nano-banana-2.1" },
  { label: "Gemini · Nano Banana Pro (3 Pro Image)", value: "gemini-3-pro-image" },
  { label: "Gemini · Nano Banana 2 (3.1 Flash Image)", value: "gemini-3.1-flash-image" },
  { label: "Gemini · Nano Banana 2 Lite (fastest, cheapest)", value: "gemini-3.1-flash-lite-image" },
];
export const DEFAULT_GEMINI_MODEL = "gemini-nano-banana-3";

export const OPENAI_IMAGE_MODELS = [
  { label: "OpenAI · GPT Image 2.6 Sunburst", value: "gpt-image-2.6-sunburst" },
  { label: "OpenAI · GPT Image 2.6 Flare (faster)", value: "gpt-image-2.6-flare" },
  { label: "OpenAI · GPT Image 2.5 Sunburst", value: "gpt-image-2.5-sunburst" },
  { label: "OpenAI · GPT Image 1.5", value: "gpt-image-1.5" },
];
export const DEFAULT_IMAGE_MODEL = "gpt-image-2.6-sunburst";

/** One list for the editor: "Automatic" picks the best model of the connection's provider. */
export const IMAGE_MODELS = [{ label: "Automatic (best for your connection)", value: "" }, ...GEMINI_MODELS, ...OPENAI_IMAGE_MODELS];

/** Image shapes, with what each provider calls them. */
export const SHAPES: Record<string, { label: string; openai: string; gemini: string }> = {
  square: { label: "Square 1:1", openai: "1024x1024", gemini: "1:1" },
  portrait: { label: "Portrait 4:5 (Instagram feed)", openai: "1024x1536", gemini: "4:5" },
  story: { label: "Tall 9:16 (stories, reels)", openai: "1024x1536", gemini: "9:16" },
  landscape: { label: "Landscape 3:2", openai: "1536x1024", gemini: "3:2" },
  wide: { label: "Wide 16:9 (banners, YouTube)", openai: "1536x1024", gemini: "16:9" },
  auto: { label: "Automatic", openai: "auto", gemini: "" },
};
/** Older workflows stored OpenAI pixel sizes. */
export const shapeOf = (v: unknown) =>
  ({ "1024x1024": "square", "1024x1536": "portrait", "1536x1024": "landscape" } as Record<string, string>)[String(v)] ?? (SHAPES[String(v)] ? String(v) : "square");
