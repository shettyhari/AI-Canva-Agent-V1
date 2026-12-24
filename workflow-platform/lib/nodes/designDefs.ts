import { FORMATS, IMAGE_MODELS, LAYOUTS, SHAPES } from "../design/options";
import type { CredentialTypeDef, FieldDef, NodeDef } from "./catalog";

// "Design" modules: AI images (Google Gemini or OpenAI) and pixel-exact branded designs.

const when = (key: string, values: string[], f: Omit<FieldDef, "showIf">): FieldDef => ({ ...f, showIf: { key, values } });

const EDIT_OPS = ["edit", "removeBackground", "replaceBackground"];

export const DESIGN_DEFS: NodeDef[] = [
  {
    type: "design.aiImage",
    label: "AI Image",
    category: "Design",
    icon: "✦",
    color: "#4285F4",
    description: "Create an image from a description, edit a photo, or remove / replace its background (Google Gemini or OpenAI).",
    outputs: ["main"],
    fields: [
      { key: "credential", label: "AI connection", type: "credential", credentialTypes: ["gemini", "openai"], default: "", help: "Google Gemini (Nano Banana) or OpenAI. Add one on the Connections page." },
      {
        key: "operation",
        label: "What to do",
        type: "select",
        default: "generate",
        noExpressions: true,
        options: [
          { label: "Create a new image", value: "generate" },
          { label: "Edit a photo (describe the change)", value: "edit" },
          { label: "Remove the background (transparent PNG)", value: "removeBackground" },
          { label: "Replace the background", value: "replaceBackground" },
        ],
      },
      when("operation", EDIT_OPS, {
        key: "imageUrl",
        label: "Photo",
        type: "string",
        default: "{{ $json.imageUrl }}",
        help: "A link to the photo (PNG/JPG/WebP). Several photos: separate with commas, e.g. a product + a style reference.",
      }),
      when("operation", ["generate", "edit"], {
        key: "prompt",
        label: "Description",
        type: "text",
        default: "",
        placeholder: "e.g. A bright flat-lay photo of a coffee cup on a marble table, morning light, no text",
        help: "Be specific about subject, style, colours and mood. Leave out words you want on the design: add text with the Branded Design module so it is spelled right.",
      }),
      when("operation", ["replaceBackground"], { key: "scene", label: "New background", type: "text", default: "", placeholder: "e.g. a sunny beach at golden hour" }),
      {
        key: "size",
        label: "Shape",
        type: "select",
        default: "square",
        options: Object.entries(SHAPES).map(([value, s]) => ({ label: s.label, value })),
        help: "OpenAI only has square, portrait and landscape, so it uses the closest one.",
      },
      {
        key: "quality",
        label: "Quality",
        type: "select",
        default: "medium",
        options: [
          { label: "Low (fastest, cheapest)", value: "low" },
          { label: "Medium", value: "medium" },
          { label: "High (best, slower; Gemini makes it 2K)", value: "high" },
        ],
      },
      when("operation", ["generate", "edit"], {
        key: "background",
        label: "Background",
        type: "select",
        default: "auto",
        options: [
          { label: "Normal", value: "auto" },
          { label: "Transparent (for logos, stickers, cut-outs)", value: "transparent" },
        ],
      }),
      { key: "count", label: "How many versions", type: "number", default: 1, help: "1 to 4. Each version becomes its own item." },
      { key: "model", label: "Model", type: "select", default: "", options: IMAGE_MODELS, noExpressions: true, help: "A model from the other provider than your connection is ignored." },
    ],
  },
  {
    type: "design.brand",
    label: "Branded Design",
    category: "Design",
    icon: "Aa",
    color: "#6d5bd0",
    description: "Put headline, text, button and your logo on a photo in your brand colours and font. Pixel-exact, in any social or ad size.",
    outputs: ["main"],
    fields: [
      { key: "credential", label: "Brand kit", type: "credential", credentialTypes: ["brandKit"], default: "", help: "Your logo, colours and font. Add one on the Connections page (Brand kit)." },
      { key: "layout", label: "Layout", type: "select", default: "overlay", options: LAYOUTS },
      {
        key: "format",
        label: "Size",
        type: "select",
        default: "square",
        options: [
          ...Object.entries(FORMATS).map(([value, f]) => ({ label: f.label, value })),
          { label: "Ad set: square + story + landscape (3 images)", value: "adset" },
        ],
      },
      { key: "imageUrl", label: "Photo (optional)", type: "string", default: "{{ $json.imageUrl }}", help: "Usually the image from an AI Image module before this one." },
      { key: "eyebrow", label: "Small label (optional)", type: "string", default: "", placeholder: "e.g. NEW, LIMITED OFFER" },
      { key: "headline", label: "Headline", type: "string", default: "" },
      { key: "subtext", label: "Text (optional)", type: "text", default: "" },
      { key: "cta", label: "Button (optional)", type: "string", default: "", placeholder: "e.g. Shop now" },
    ],
  },
];

export const DESIGN_CREDENTIAL_TYPES: CredentialTypeDef[] = [
  {
    type: "gemini",
    label: "Google Gemini",
    brand: "googlegemini",
    help: "In Google AI Studio: Get API key → Create API key. One key works for both AI text/agents (Gemini) and images (Nano Banana). Image models need billing turned on for that project.",
    docsUrl: "https://aistudio.google.com/apikey",
    fields: [{ key: "apiKey", label: "API key", secret: true, placeholder: "AIza..." }],
  },
  {
    type: "brandKit",
    label: "Brand kit",
    color: "#6d5bd0",
    help: "Your brand for designs. Colours as hex codes (e.g. #1E3A8A). Logo: a link to a PNG/SVG, ideally with a transparent background. Font: any Google Fonts name (e.g. Inter, Montserrat, Poppins).",
    docsUrl: "https://fonts.google.com/",
    fields: [
      { key: "brandName", label: "Brand name", placeholder: "e.g. Acme Coffee" },
      { key: "primaryColor", label: "Main colour", placeholder: "#1E3A8A" },
      { key: "accentColor", label: "Accent colour (buttons, labels)", placeholder: "#F59E0B" },
      { key: "textColor", label: "Dark text colour", placeholder: "#111827" },
      { key: "backgroundColor", label: "Light background colour", placeholder: "#FFFFFF" },
      { key: "logoUrl", label: "Logo link (PNG or SVG)", placeholder: "https://…/logo.png" },
      { key: "fontFamily", label: "Font (Google Fonts name)", placeholder: "Inter", default: "Inter" },
    ],
  },
];
