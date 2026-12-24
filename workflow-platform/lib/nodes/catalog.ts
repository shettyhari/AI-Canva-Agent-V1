// Node catalog: what each node looks like and which settings it has.
// Safe to import in the browser. The server-side behaviour lives in lib/nodes/executors.ts.
import { OPERATORS } from "../compare";
import { APP_CREDENTIAL_TYPES, APP_DEFS } from "./apps";
import { DESIGN_CREDENTIAL_TYPES, DESIGN_DEFS } from "./designDefs";

// To add a node: add a definition here and an executor with the same `type` there.

export type FieldType =
  | "string"
  | "text"
  | "number"
  | "boolean"
  | "select"
  | "json"
  | "code"
  | "credential";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  default?: any;
  options?: { label: string; value: string }[];
  placeholder?: string;
  help?: string;
  credentialTypes?: string[]; // for type "credential"
  showIf?: { key: string; values: any[] };
  noExpressions?: boolean; // value is used literally
}

export type Category = "Triggers" | "Core" | "AI" | "Design" | "Google" | "Email" | "Messaging" | "Business apps";
export const CATEGORIES: Category[] = ["Triggers", "Core", "AI", "Design", "Google", "Email", "Messaging", "Business apps"];

export interface NodeDef {
  type: string;
  label: string;
  category: Category;
  description: string;
  icon: string; // short glyph shown on the node when there is no brand logo
  brand?: string; // key in lib/brands.ts: show the app's logo
  color: string;
  isTrigger?: boolean;
  outputs: string[]; // output port names; "main" for a single output
  fields: FieldDef[];
}

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({ label: m, value: m }));

const MODEL_HELP =
  "Leave empty for the default (claude-opus-5-5 for Claude, gemini-4-hydrogen for Gemini). Other Gemini options: gemini-3.8-flash, gemini-3.5-flash-lite (cheapest). OpenAI default: gpt-6.2-astra (falls back to the best model on your account).";

const BUILTIN_DEFS: NodeDef[] = [
  // ---------------- Triggers ----------------
  {
    type: "trigger.manual",
    label: "Manual Trigger",
    category: "Triggers",
    description: "Starts the workflow when you click Run.",
    icon: "▶",
    color: "#6366f1",
    isTrigger: true,
    outputs: ["main"],
    fields: [
      {
        key: "testData",
        label: "Test data (JSON)",
        type: "json",
        default: "{}",
        help: "The item this trigger outputs when you click Run.",
      },
    ],
  },
  {
    type: "trigger.webhook",
    label: "Webhook",
    category: "Triggers",
    description: "Starts the workflow when an HTTP request arrives.",
    icon: "⇥",
    color: "#6366f1",
    isTrigger: true,
    outputs: ["main"],
    fields: [
      { key: "path", label: "Path", type: "string", default: "my-hook", noExpressions: true, help: "URL: /api/webhook/<path>" },
      {
        key: "method",
        label: "HTTP method",
        type: "select",
        default: "POST",
        options: [{ label: "Any", value: "ANY" }, ...HTTP_METHODS],
      },
      {
        key: "respond",
        label: "Respond",
        type: "select",
        default: "immediately",
        options: [
          { label: "Immediately (202 + execution id)", value: "immediately" },
          { label: "With last node's output", value: "lastNode" },
        ],
      },
      {
        key: "testData",
        label: "Test payload (JSON)",
        type: "json",
        default: '{"body": {"message": "hello"}, "query": {}, "headers": {}}',
        help: "Used when you click Run in the editor.",
      },
    ],
  },
  {
    type: "trigger.schedule",
    label: "Schedule",
    category: "Triggers",
    description: "Runs the workflow on a cron schedule while it is active.",
    icon: "⏱",
    color: "#6366f1",
    isTrigger: true,
    outputs: ["main"],
    fields: [
      {
        key: "cron",
        label: "Cron expression",
        type: "string",
        default: "0 9 * * 1-5",
        noExpressions: true,
        help: "minute hour day month weekday. Example: 0 9 * * 1-5 = 09:00 on weekdays. */5 * * * * = every 5 minutes.",
      },
      { key: "timezone", label: "Time zone", type: "string", default: "", placeholder: "e.g. Asia/Dubai (server time if empty)", noExpressions: true },
    ],
  },

  // ---------------- Core ----------------
  {
    type: "core.http",
    label: "HTTP Request",
    category: "Core",
    description: "Call any REST API.",
    icon: "⇄",
    color: "#0ea5e9",
    outputs: ["main"],
    fields: [
      { key: "method", label: "Method", type: "select", default: "GET", options: HTTP_METHODS },
      { key: "url", label: "URL", type: "string", default: "https://httpbin.org/get" },
      { key: "credential", label: "Auth header credential", type: "credential", credentialTypes: ["httpHeader"], default: "" },
      { key: "headers", label: "Headers (JSON)", type: "json", default: "{}" },
      { key: "query", label: "Query parameters (JSON)", type: "json", default: "{}" },
      {
        key: "body",
        label: "Body (JSON)",
        type: "json",
        default: "{}",
        showIf: { key: "method", values: ["POST", "PUT", "PATCH", "DELETE"] },
      },
      { key: "timeoutSec", label: "Timeout (seconds)", type: "number", default: 30 },
      { key: "ignoreErrors", label: "Don't fail on 4xx/5xx", type: "boolean", default: false },
    ],
  },
  {
    type: "core.set",
    label: "Edit Fields",
    category: "Core",
    description: "Add, change or reshape fields on each item.",
    icon: "✎",
    color: "#0ea5e9",
    outputs: ["main"],
    fields: [
      {
        key: "mode",
        label: "Mode",
        type: "select",
        default: "merge",
        options: [
          { label: "Merge into item", value: "merge" },
          { label: "Replace item", value: "replace" },
        ],
      },
      { key: "fields", label: "Fields (JSON)", type: "json", default: '{\n  "greeting": "Hello {{ $json.name }}"\n}' },
    ],
  },
  {
    type: "core.if",
    label: "If",
    category: "Core",
    description: "Route items to true or false.",
    icon: "◇",
    color: "#f59e0b",
    outputs: ["true", "false"],
    fields: [
      { key: "left", label: "Value", type: "string", default: "{{ $json.status }}" },
      {
        key: "operator",
        label: "Condition",
        type: "select",
        default: "equals",
        options: OPERATORS.map(({ label, value }) => ({ label, value })),
      },
      {
        key: "right",
        label: "Compare to",
        type: "string",
        default: "",
        showIf: { key: "operator", values: OPERATORS.filter((o) => o.needsRight).map((o) => o.value) },
      },
    ],
  },
  {
    type: "core.router",
    label: "Router",
    category: "Core",
    description: "Split the flow into several routes. Add a filter on each route's connection.",
    icon: "⑂",
    color: "#8b5cf6",
    outputs: ["main"],
    fields: [],
  },
  {
    type: "core.code",
    label: "Code",
    category: "Core",
    description: "Run JavaScript on your items.",
    icon: "{}",
    color: "#64748b",
    outputs: ["main"],
    fields: [
      {
        key: "mode",
        label: "Run",
        type: "select",
        default: "all",
        options: [
          { label: "Once for all items", value: "all" },
          { label: "Once per item", value: "each" },
        ],
      },
      {
        key: "code",
        label: "JavaScript",
        type: "code",
        noExpressions: true,
        default:
          "// `items` = array of input items. Return an array of objects.\n// (Per-item mode: use `item` and return one object.)\nreturn items.map(item => ({ ...item, processedAt: new Date().toISOString() }));",
        help: "Available: items / item, $node(name), console.log, fetch. Async/await is allowed.",
      },
    ],
  },
  {
    type: "core.splitOut",
    label: "Split Out",
    category: "Core",
    description: "Turn a list field into one item per entry.",
    icon: "⋔",
    color: "#64748b",
    outputs: ["main"],
    fields: [{ key: "field", label: "List field", type: "string", default: "items", noExpressions: true, help: "Dot path, e.g. body.results" }],
  },
  {
    type: "core.aggregate",
    label: "Aggregate",
    category: "Core",
    description: "Combine all items into one item with a list.",
    icon: "⋈",
    color: "#64748b",
    outputs: ["main"],
    fields: [{ key: "field", label: "Output field", type: "string", default: "items", noExpressions: true }],
  },
  {
    type: "core.wait",
    label: "Wait",
    category: "Core",
    description: "Pause before continuing.",
    icon: "⌛",
    color: "#64748b",
    outputs: ["main"],
    fields: [{ key: "seconds", label: "Seconds", type: "number", default: 5, help: "Maximum 300." }],
  },

  // ---------------- AI ----------------
  {
    type: "ai.llm",
    label: "AI: Generate Text",
    category: "AI",
    description: "Send a prompt to Claude or OpenAI and get the answer.",
    icon: "✦",
    color: "#d97757",
    outputs: ["main"],
    fields: [
      {
        key: "credential",
        label: "AI credential",
        type: "credential",
        credentialTypes: ["anthropic", "gemini", "openai"],
        default: "",
        help: "Empty = Anthropic using the server's ANTHROPIC_API_KEY or `ant auth login`.",
      },
      { key: "model", label: "Model", type: "string", default: "", placeholder: "claude-opus-5-5", help: MODEL_HELP, noExpressions: true },
      { key: "system", label: "System prompt", type: "text", default: "You are a helpful assistant." },
      { key: "prompt", label: "Prompt", type: "text", default: "Summarise this in one sentence:\n\n{{ $json.text }}" },
      {
        key: "effort",
        label: "Effort (Claude)",
        type: "select",
        default: "low",
        options: [
          { label: "Low (fast, cheap)", value: "low" },
          { label: "Medium", value: "medium" },
          { label: "High (best for hard tasks)", value: "high" },
        ],
      },
      { key: "maxTokens", label: "Max output tokens", type: "number", default: 16000 },
      { key: "parseJson", label: "Parse answer as JSON", type: "boolean", default: false, help: "Adds a `json` field when the answer is valid JSON." },
    ],
  },
  {
    type: "ai.agent",
    label: "AI Agent",
    category: "AI",
    description: "An AI that can call tools in a loop and remember conversations.",
    icon: "✺",
    color: "#d97757",
    outputs: ["main"],
    fields: [
      {
        key: "credential",
        label: "AI credential",
        type: "credential",
        credentialTypes: ["anthropic", "gemini", "openai"],
        default: "",
        help: "Empty = Anthropic using the server's ANTHROPIC_API_KEY or `ant auth login`.",
      },
      { key: "model", label: "Model", type: "string", default: "", placeholder: "claude-opus-5-5", help: MODEL_HELP, noExpressions: true },
      { key: "system", label: "Instructions", type: "text", default: "You are a helpful assistant for our team. Use tools when they help." },
      { key: "prompt", label: "User message", type: "text", default: "{{ $json.message }}" },
      { key: "toolHttp", label: "Tool: HTTP requests", type: "boolean", default: true },
      { key: "toolCalculator", label: "Tool: calculator", type: "boolean", default: true },
      { key: "toolTime", label: "Tool: current date & time", type: "boolean", default: true },
      { key: "toolWebSearch", label: "Tool: web search (Claude only)", type: "boolean", default: false },
      { key: "toolImage", label: "Tool: create & edit images (Gemini or OpenAI)", type: "boolean", default: false },
      {
        key: "imageCredential",
        label: "Connection for images (Gemini or OpenAI)",
        help: "Leave empty to use the agent's own Gemini or OpenAI connection.",
        type: "credential",
        credentialTypes: ["gemini", "openai"],
        default: "",
        showIf: { key: "toolImage", values: [true] },
      },
      { key: "toolDesign", label: "Tool: branded designs (logo, colours, sizes)", type: "boolean", default: false },
      {
        key: "brandKit",
        label: "Brand kit for designs",
        type: "credential",
        credentialTypes: ["brandKit"],
        default: "",
        showIf: { key: "toolDesign", values: [true] },
      },
      {
        key: "memoryKey",
        label: "Memory session key",
        type: "string",
        default: "",
        placeholder: "e.g. {{ $json.userId }}",
        help: "Same key = the agent remembers earlier messages. Empty = no memory.",
      },
      { key: "memoryWindow", label: "Messages to remember", type: "number", default: 20 },
      {
        key: "effort",
        label: "Effort (Claude)",
        type: "select",
        default: "medium",
        options: [
          { label: "Low", value: "low" },
          { label: "Medium", value: "medium" },
          { label: "High", value: "high" },
        ],
      },
      { key: "maxIterations", label: "Max tool rounds", type: "number", default: 10 },
      { key: "maxTokens", label: "Max output tokens per round", type: "number", default: 16000 },
    ],
  },

  // ---------------- Integrations ----------------
  {
    type: "int.emailRead",
    label: "Read Email",
    category: "Email",
    brand: "gmail",
    description: "Get new emails from Gmail, Outlook or any IMAP inbox.",
    icon: "📥",
    color: "#ea4335",
    outputs: ["main"],
    fields: [
      {
        key: "credential",
        label: "Email account",
        type: "credential",
        credentialTypes: ["google", "gmail", "imap"],
        default: "",
        help: "Use 'Connect Google' on the Connections page, or an IMAP login.",
      },
      { key: "mailbox", label: "Folder", type: "string", default: "INBOX", noExpressions: true },
      {
        key: "firstRunHours",
        label: "First run: look back (hours)",
        type: "number",
        default: 12,
        help: "After the first scheduled run, only emails that arrived since the previous run are returned.",
      },
      { key: "maxEmails", label: "Max emails per run", type: "number", default: 50 },
      { key: "unreadOnly", label: "Only unread emails", type: "boolean", default: false },
      { key: "markAsRead", label: "Mark them as read", type: "boolean", default: false },
    ],
  },
  {
    type: "int.whatsapp",
    label: "WhatsApp (CallMeBot)",
    category: "Messaging",
    brand: "whatsapp",
    description: "Free: send a WhatsApp message to your own phone through CallMeBot.",
    icon: "✆",
    color: "#25d366",
    outputs: ["main"],
    fields: [
      { key: "credential", label: "WhatsApp (CallMeBot) credential", type: "credential", credentialTypes: ["callmebot"], default: "" },
      { key: "message", label: "Message", type: "text", default: "{{ $json.text }}", help: "WhatsApp formatting: *bold*, _italic_. Long messages are split into parts." },
    ],
  },
  {
    type: "int.email",
    label: "Send Email (SMTP)",
    category: "Email",
    description: "Send an email over SMTP.",
    icon: "✉",
    color: "#10b981",
    outputs: ["main"],
    fields: [
      { key: "credential", label: "SMTP credential", type: "credential", credentialTypes: ["smtp"], default: "" },
      { key: "to", label: "To", type: "string", default: "" },
      { key: "subject", label: "Subject", type: "string", default: "" },
      { key: "text", label: "Text body", type: "text", default: "" },
      { key: "html", label: "HTML body (optional)", type: "text", default: "" },
      { key: "attachments", label: "Attach images / files (optional)", type: "string", default: "", placeholder: "{{ $json.imageUrl }}", help: "One or more links, separated by commas." },
    ],
  },
  {
    type: "int.slack",
    label: "Slack (webhook)",
    category: "Messaging",
    description: "Post to a Slack channel via an incoming webhook.",
    icon: "#",
    color: "#10b981",
    outputs: ["main"],
    fields: [
      { key: "credential", label: "Slack webhook credential", type: "credential", credentialTypes: ["slackWebhook"], default: "" },
      { key: "text", label: "Message", type: "text", default: "New event: {{ $json.message }}" },
    ],
  },
];

export const NODE_DEFS: NodeDef[] = [...BUILTIN_DEFS, ...DESIGN_DEFS, ...APP_DEFS];

export const NODE_DEF_MAP: Record<string, NodeDef> = Object.fromEntries(NODE_DEFS.map((d) => [d.type, d]));

export function defaultParams(def: NodeDef): Record<string, any> {
  return Object.fromEntries(def.fields.map((f) => [f.key, f.default ?? ""]));
}

// ---------------- Credential types ----------------

export interface CredentialTypeDef {
  type: string;
  label: string;
  fields: { key: string; label: string; secret?: boolean; placeholder?: string; default?: string }[];
  oauth?: boolean; // created by a "Connect" button, not the manual form
  brand?: string;
  color?: string; // badge colour when there is no logo
  help?: string; // where to get the key
  docsUrl?: string;
}

const BUILTIN_CREDENTIAL_TYPES: CredentialTypeDef[] = [
  { type: "anthropic", label: "Anthropic (Claude)", brand: "claude", help: "In the Claude Console: Settings → API keys → Create key. The account needs some credit under Billing.", docsUrl: "https://console.anthropic.com/settings/keys", fields: [{ key: "apiKey", label: "API key", secret: true, placeholder: "sk-ant-..." }] },
  {
    type: "openai",
    label: "OpenAI",
    fields: [
      { key: "apiKey", label: "API key", secret: true, placeholder: "sk-..." },
      { key: "baseUrl", label: "Base URL (optional)", default: "https://api.openai.com/v1" },
    ],
  },
  {
    type: "smtp",
    label: "SMTP email",
    fields: [
      { key: "host", label: "Host", placeholder: "smtp.example.com" },
      { key: "port", label: "Port", default: "587" },
      { key: "secure", label: "Use TLS from start (true for port 465)", default: "false" },
      { key: "user", label: "Username" },
      { key: "pass", label: "Password", secret: true },
      { key: "from", label: "From address", placeholder: "Bot <bot@example.com>" },
    ],
  },
  { type: "gmail", label: "Gmail (connected with Google)", oauth: true, brand: "gmail", fields: [] },
  { type: "google", label: "Google account (connected)", oauth: true, brand: "google", fields: [] },
  {
    type: "googleApp",
    label: "Google OAuth app (enables Connect Google)",
    fields: [
      { key: "clientId", label: "Client ID", placeholder: "xxxx.apps.googleusercontent.com" },
      { key: "clientSecret", label: "Client secret", secret: true, placeholder: "GOCSPX-..." },
    ],
  },
  {
    type: "imap",
    label: "Email inbox (IMAP: Gmail, Outlook…)",
    brand: "gmail",
    help: "Quickest way to read Gmail: turn on 2-Step Verification, create an App Password (link below), and paste it here with host imap.gmail.com, port 993. The 'Google' connection is the alternative that needs no password but a one-time Google Cloud setup.",
    docsUrl: "https://myaccount.google.com/apppasswords",
    fields: [
      { key: "host", label: "IMAP host", default: "imap.gmail.com", placeholder: "imap.gmail.com / outlook.office365.com" },
      { key: "port", label: "Port", default: "993" },
      { key: "user", label: "Email address" },
      { key: "pass", label: "App password", secret: true, placeholder: "Gmail: 16-letter App Password, not your normal password" },
    ],
  },
  {
    type: "callmebot",
    label: "WhatsApp via CallMeBot",
    brand: "whatsapp",
    help: "Free, sends only to your own number. Open the page below, save CallMeBot's number in your phone, send it the activation message on WhatsApp, and it replies with your API key.",
    docsUrl: "https://www.callmebot.com/blog/free-api-whatsapp-messages/",
    fields: [
      { key: "phone", label: "Your WhatsApp number", placeholder: "+9715XXXXXXXX (with country code)" },
      { key: "apiKey", label: "CallMeBot API key", secret: true },
    ],
  },
  { type: "slackWebhook", label: "Slack incoming webhook", fields: [{ key: "url", label: "Webhook URL", secret: true, placeholder: "https://hooks.slack.com/services/..." }] },
  {
    type: "httpHeader",
    label: "HTTP header auth",
    fields: [
      { key: "name", label: "Header name", default: "Authorization" },
      { key: "value", label: "Header value", secret: true, placeholder: "Bearer ..." },
    ],
  },
];

// Badge colours for apps without a logo in the icon set.
const BADGE: Record<string, string> = {
  openai: "#10A37F", smtp: "#64748B", googleApp: "#4285F4", slackWebhook: "#4A154B", slackBot: "#4A154B",
  teamsWebhook: "#5059C9", twilio: "#F22F46", httpHeader: "#475569", imap: "#EA4335",
};
export const CREDENTIAL_TYPES: CredentialTypeDef[] = [...BUILTIN_CREDENTIAL_TYPES, ...DESIGN_CREDENTIAL_TYPES, ...APP_CREDENTIAL_TYPES].map((t) => ({
  ...t,
  color: t.color ?? BADGE[t.type],
}));
