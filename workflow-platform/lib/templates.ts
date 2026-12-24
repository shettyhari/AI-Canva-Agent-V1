import { defaultParams, NODE_DEF_MAP } from "./nodes/catalog";
import type { WorkflowGraph } from "./types";

// Ready-made workflows shown on the Workflows page. Each one is a straight line of modules;
// the user only has to pick their connections and press Run once.

interface Step { type: string; name: string; params?: Record<string, any> }
export interface Template { id: string; name: string; description: string; steps: Step[] }

const EMAIL_PROMPT = `Sort these {{ $json.emails.length }} new emails into these categories, in this order:
🔴 Urgent / action needed
💼 Clients & business
💰 Finance & invoices
📅 Meetings & calendar
📰 Newsletters & promotions
📦 Other

Write a short WhatsApp update:
- First line: *📬 Email update* – {{ $json.emails.length }} new
- Then one section per category that has emails: the category on its own line in *bold* with the count
- Under it, one line per email: • Sender – what it is about and what I need to do (max 15 words)
- Newsletters & promotions: just list the senders on one line.
- Skip categories with no emails. Use WhatsApp formatting only (*bold*, _italic_).
- Reply with the message only.

Emails (JSON):
{{ JSON.stringify($json.emails.map(e => ({ from: e.fromName + " <" + e.from + ">", subject: e.subject, preview: e.preview.slice(0, 300) }))) }}`;

export const TEMPLATES: Template[] = [
  {
    id: "email-whatsapp",
    name: "Email digest to WhatsApp",
    description: "Twice a day, AI sorts your new emails into categories and sends you a summary on WhatsApp.",
    steps: [
      { type: "trigger.schedule", name: "Twice a day", params: { cron: "0 9,17 * * *" } },
      { type: "int.emailRead", name: "Read new emails" },
      { type: "core.aggregate", name: "Collect emails", params: { field: "emails" } },
      { type: "ai.llm", name: "Sort into categories", params: { effort: "low", maxTokens: 4000, system: "You are my email assistant. Be accurate: never invent emails or details.", prompt: EMAIL_PROMPT } },
      { type: "int.whatsapp", name: "Send to my WhatsApp", params: { message: "{{ $json.text }}" } },
    ],
  },
  {
    id: "form-sheets",
    name: "Website form to Google Sheets",
    description: "Every form submission sent to a webhook URL is added as a new row in a spreadsheet.",
    steps: [
      { type: "trigger.webhook", name: "Form submitted", params: { path: "website-form", testData: '{\n  "name": "Sara Ahmed",\n  "email": "sara@example.com",\n  "message": "Hi, I would like a quote."\n}' } },
      { type: "google.sheets", name: "Add row to sheet", params: { operation: "append", row: '{\n  "Date": "{{ $now }}",\n  "Name": "{{ $json.name }}",\n  "Email": "{{ $json.email }}",\n  "Message": "{{ $json.message }}"\n}' } },
    ],
  },
  {
    id: "lead-hubspot-slack",
    name: "New lead to HubSpot + Slack",
    description: "Save each new lead as a HubSpot contact and tell the sales channel in Slack.",
    steps: [
      { type: "trigger.webhook", name: "New lead", params: { path: "new-lead", testData: '{\n  "firstname": "Omar",\n  "lastname": "Khan",\n  "email": "omar@example.com",\n  "company": "Acme"\n}' } },
      { type: "app.hubspot", name: "Save contact", params: { operation: "upsertContact", email: "{{ $json.email }}", firstname: "{{ $json.firstname }}", lastname: "{{ $json.lastname }}", company: "{{ $json.company }}" } },
      { type: "app.slack", name: "Tell sales", params: { channel: "#sales", text: '*New lead:* {{ $node("New lead").json.firstname }} {{ $node("New lead").json.lastname }} ({{ $node("New lead").json.company }}) – {{ $node("New lead").json.email }}' } },
    ],
  },
  {
    id: "agenda-telegram",
    name: "Morning agenda on Telegram",
    description: "Every weekday at 8:00, get today's Google Calendar events as a short Telegram message.",
    steps: [
      { type: "trigger.schedule", name: "Weekdays 8:00", params: { cron: "0 8 * * 1-5" } },
      { type: "google.calendar", name: "Today's events", params: { operation: "list", days: 1 } },
      { type: "core.aggregate", name: "Collect events", params: { field: "events" } },
      { type: "ai.llm", name: "Write agenda", params: { effort: "low", maxTokens: 2000, prompt: "Write a short, friendly agenda for today from these calendar events (time – title, one per line). If there are none, say the day is free.\n\n{{ JSON.stringify($json.events) }}" } },
      { type: "app.telegram", name: "Send on Telegram", params: { text: "{{ $json.text }}" } },
    ],
  },
  {
    id: "github-discord",
    name: "Daily GitHub issues to Discord",
    description: "Each morning, post a summary of open GitHub issues to your team's Discord channel.",
    steps: [
      { type: "trigger.schedule", name: "Every morning", params: { cron: "0 9 * * *" } },
      { type: "app.github", name: "Open issues", params: { operation: "listIssues", limit: 30 } },
      { type: "core.aggregate", name: "Collect issues", params: { field: "issues" } },
      { type: "ai.llm", name: "Summarise", params: { effort: "low", maxTokens: 2000, prompt: "Summarise these open GitHub issues for the team in a short Discord message: group them by theme, mention the issue numbers.\n\n{{ JSON.stringify($json.issues) }}" } },
      { type: "app.discord", name: "Post to Discord", params: { content: "{{ $json.text }}" } },
    ],
  },
];


const COPY_SYSTEM =
  "You are a senior social media copywriter and art director. You write short, punchy, on-brand copy and describe photos for an image AI. Reply with JSON only.";
const copyPrompt = (what: string) => `${what}

Reply with only this JSON:
{
  "eyebrow": "2-3 word label in capitals, or empty",
  "headline": "max 6 words, no full stop",
  "subtext": "one supporting line, max 12 words",
  "cta": "2-3 word button text",
  "caption": "a social media caption with 2-3 relevant hashtags",
  "imagePrompt": "a detailed description of a photo for the background: subject, setting, light, colours, mood, camera angle. Leave calm empty space for text. No words, letters or logos in the image."
}`;

export const DESIGN_TEMPLATES: Template[] = [
  {
    id: "ai-social-post",
    name: "AI graphic designer: social post",
    description: "Give a topic. AI writes the copy, creates the photo and lays it out in your brand, then sends it to Telegram.",
    steps: [
      { type: "trigger.manual", name: "Post idea", params: { testData: '{\n  "topic": "Our new cold brew is back for summer",\n  "audience": "young professionals"\n}' } },
      { type: "ai.llm", name: "Write the copy", params: { effort: "low", maxTokens: 1500, parseJson: true, system: COPY_SYSTEM, prompt: copyPrompt("Create an Instagram post about: {{ $json.topic }}. Audience: {{ $json.audience }}.") } },
      { type: "design.aiImage", name: "Create the photo", params: { operation: "generate", prompt: "{{ $json.json.imagePrompt }}", size: "square", quality: "medium" } },
      { type: "design.brand", name: "Brand it", params: { layout: "overlay", format: "square", imageUrl: "{{ $json.imageUrl }}", eyebrow: '{{ $node("Write the copy").json.json.eyebrow }}', headline: '{{ $node("Write the copy").json.json.headline }}', subtext: '{{ $node("Write the copy").json.json.subtext }}', cta: '{{ $node("Write the copy").json.json.cta }}' } },
      { type: "app.telegram", name: "Send for approval", params: { imageUrl: "{{ $json.imageUrl }}", text: '{{ $node("Write the copy").json.json.caption }}' } },
    ],
  },
  {
    id: "ad-set-drive",
    name: "Ad set in 3 sizes to Google Drive",
    description: "From a product and offer, make matching square, story and landscape ads and save them to Drive.",
    steps: [
      { type: "trigger.manual", name: "Product & offer", params: { testData: '{\n  "product": "Wireless noise-cancelling headphones",\n  "offer": "20% off this weekend"\n}' } },
      { type: "ai.llm", name: "Write the ad", params: { effort: "low", maxTokens: 1500, parseJson: true, system: COPY_SYSTEM, prompt: copyPrompt("Create a paid social ad for {{ $json.product }}. Offer: {{ $json.offer }}. Make the offer clear.") } },
      { type: "design.aiImage", name: "Create product photo", params: { operation: "generate", prompt: "{{ $json.json.imagePrompt }}", size: "landscape", quality: "high" } },
      { type: "design.brand", name: "Lay out 3 sizes", params: { layout: "split", format: "adset", imageUrl: "{{ $json.imageUrl }}", eyebrow: '{{ $node("Write the ad").json.json.eyebrow }}', headline: '{{ $node("Write the ad").json.json.headline }}', subtext: '{{ $node("Write the ad").json.json.subtext }}', cta: '{{ $node("Write the ad").json.json.cta }}' } },
      { type: "google.drive", name: "Save to Drive", params: { mimeType: "fromLink", fileUrl: "{{ $json.imageUrl }}", name: "ad-{{ $json.format }}-{{ $today }}.png" } },
    ],
  },
  {
    id: "photo-background",
    name: "Product photo: new background",
    description: "Put a product photo in a new scene (or cut it out) with AI, then save the result to Google Drive.",
    steps: [
      { type: "trigger.manual", name: "Photo & scene", params: { testData: '{\n  "imageUrl": "https://…/your-product.jpg",\n  "scene": "a marble kitchen counter in soft morning light"\n}' } },
      { type: "design.aiImage", name: "Change background", params: { operation: "replaceBackground", imageUrl: "{{ $json.imageUrl }}", scene: "{{ $json.scene }}", size: "square", quality: "high" } },
      { type: "google.drive", name: "Save to Drive", params: { mimeType: "fromLink", fileUrl: "{{ $json.imageUrl }}", name: "product-{{ $today }}.png" } },
    ],
  },
  {
    id: "designer-agent",
    name: "Graphic designer AI agent",
    description: "Ask in plain words (\"3 posts for our Friday sale\"). The agent plans, creates images and branded designs, and sends you the links.",
    steps: [
      { type: "trigger.manual", name: "Design request", params: { testData: '{\n  "message": "Make an Instagram post and a story announcing our Friday sale: 30% off all coffee beans."\n}' } },
      {
        type: "ai.agent",
        name: "Graphic designer",
        params: {
          toolHttp: false, toolCalculator: false, toolTime: true, toolImage: true, toolDesign: true, maxIterations: 12,
          system:
            "You are an experienced graphic designer for our brand. Your only purpose is Canva-style design work. If a request asks about PSD or Photoshop files, or anything outside design work, reply only: 'Restricted: PSD and this request are not available. This agent is for Canva design only.' " +
            "For each request: decide the formats needed, write short punchy copy (headline under 6 words), " +
            "create a fitting photo with create_image (describe it in detail, ask for empty space for text, never ask for words or logos in the photo), " +
            "then lay it out with design_post using the right layout and format. Never put long text on a design. " +
            "Finish with a short summary: one line per design with its format and link.",
          prompt: "{{ $json.message }}",
        },
      },
      { type: "app.telegram", name: "Send me the designs", params: { text: "{{ $json.text }}" } },
    ],
  },
];

/** Build the workflow graph for a template (modules in a row, linked left to right). */
export function templateGraph(t: Template): WorkflowGraph {
  const nodes = t.steps.map((s, i) => ({
    id: `n${i + 1}`,
    type: s.type,
    name: s.name,
    position: { x: i * 260, y: 100 },
    params: { ...defaultParams(NODE_DEF_MAP[s.type]), ...s.params },
  }));
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i + 1}`, source: nodes[i].id, sourceHandle: "main", target: n.id }));
  return { nodes, edges };
}
