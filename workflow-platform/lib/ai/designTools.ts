import { FORMATS, LAYOUTS } from "../design/options";
import type { Brand } from "../design/render";
import { makeDesigns, makeImages, type ImageEngine } from "../nodes/designExecutors";
import type { AgentTool } from "./tools";

// Tools that turn the AI Agent into a graphic designer.

export function imageTool(engine: ImageEngine, model?: string): AgentTool {
  return {
    name: "create_image",
    description:
      "Create a new image from a description, or edit / cut out / re-background an existing image. Returns links to the PNG files. " +
      "Do not ask for words or logos inside the image: add text with design_post so it is spelled correctly.",
    input_schema: {
      type: "object",
      properties: {
        operation: { type: "string", enum: ["generate", "edit", "removeBackground", "replaceBackground"] },
        prompt: { type: "string", description: "For generate/edit: detailed description (subject, style, colours, lighting, mood, composition, empty space for text)." },
        scene: { type: "string", description: "For replaceBackground: the new background." },
        image_urls: { type: "array", items: { type: "string" }, description: "For edit/removeBackground/replaceBackground: links of the input image(s)." },
        shape: { type: "string", enum: ["square", "portrait", "story", "landscape", "wide"], description: "portrait is 4:5, story is 9:16, wide is 16:9." },
        quality: { type: "string", enum: ["low", "medium", "high"] },
        transparent: { type: "boolean", description: "Transparent background (logos, stickers, cut-outs)." },
      },
      required: ["operation"],
      additionalProperties: false,
    },
    async run(i) {
      const size = i.shape ?? "square";
      const imgs = await makeImages(engine, {
        operation: i.operation, prompt: i.prompt, scene: i.scene, imageUrl: i.image_urls,
        size, quality: i.quality ?? "medium", background: i.transparent ? "transparent" : "auto", model,
      });
      return JSON.stringify(imgs.map((x) => ({ imageUrl: x.imageUrl })));
    },
  };
}

export function designTool(brand: Brand): AgentTool {
  return {
    name: "design_post",
    description:
      "Lay out a finished, on-brand graphic (logo, brand colours and font) with a headline, optional text, button and photo. " +
      "Text is rendered exactly. Returns links to PNG files. Use 'adset' to get square + story + landscape at once.",
    input_schema: {
      type: "object",
      properties: {
        headline: { type: "string", description: "Short and punchy, ideally under 40 characters." },
        subtext: { type: "string", description: "Optional supporting line, under 90 characters." },
        cta: { type: "string", description: "Optional button text, e.g. 'Shop now'." },
        eyebrow: { type: "string", description: "Optional small label, e.g. 'NEW'." },
        image_url: { type: "string", description: "Optional photo link (e.g. from create_image)." },
        layout: { type: "string", enum: LAYOUTS.map((l) => l.value), description: LAYOUTS.map((l) => `${l.value}: ${l.label}`).join("; ") },
        format: { type: "string", enum: [...Object.keys(FORMATS), "adset"], description: Object.entries(FORMATS).map(([k, f]) => `${k}: ${f.label}`).join("; ") },
      },
      required: ["headline", "layout", "format"],
      additionalProperties: false,
    },
    async run(i) {
      const d = await makeDesigns(brand, { ...i, imageUrl: i.image_url });
      return JSON.stringify(d.map((x) => ({ format: x.format, size: `${x.width}x${x.height}`, imageUrl: x.imageUrl })));
    },
  };
}
