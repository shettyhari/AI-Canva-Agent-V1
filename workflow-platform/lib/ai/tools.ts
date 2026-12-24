import vm from "node:vm";

// Built-in tools the AI Agent node can call. Each has a JSON Schema and a run function.
// Add your own here (e.g. "look up customer in our CRM") and a toggle in the catalog.

export interface AgentTool {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, any>; required: string[]; additionalProperties: false };
  run: (input: any) => Promise<string>;
}

const MAX_RESULT = 20_000;

export const httpTool: AgentTool = {
  name: "http_request",
  description:
    "Make an HTTP request to a URL and get the status and response body. Use for public APIs and web pages. Bodies longer than 20,000 characters are truncated.",
  input_schema: {
    type: "object",
    properties: {
      method: { type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"] },
      url: { type: "string", description: "Full URL including https://" },
      headers: { type: "object", additionalProperties: { type: "string" }, description: "Optional request headers" },
      body: { type: "string", description: "Optional request body (send JSON as a string)" },
    },
    required: ["method", "url"],
    additionalProperties: false,
  },
  async run(input) {
    const res = await fetch(input.url, {
      method: input.method,
      headers: input.headers,
      body: ["GET", "HEAD"].includes(input.method) ? undefined : input.body,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    return `HTTP ${res.status}\n${text.length > MAX_RESULT ? text.slice(0, MAX_RESULT) + "\n...[truncated]" : text}`;
  },
};

const MATH_NAMES = ["sqrt", "pow", "abs", "round", "floor", "ceil", "min", "max", "log", "exp", "sin", "cos", "tan", "PI", "E"];

export const calculatorTool: AgentTool = {
  name: "calculator",
  description: `Evaluate a math expression exactly. Supports numbers, + - * / % **, parentheses and ${MATH_NAMES.join(", ")}.`,
  input_schema: {
    type: "object",
    properties: { expression: { type: "string" } },
    required: ["expression"],
    additionalProperties: false,
  },
  async run({ expression }) {
    const stripped = String(expression).replace(new RegExp(`\\b(${MATH_NAMES.join("|")})\\b`, "g"), "");
    if (!/^[\d\s+\-*/().,%eE]*$/.test(stripped)) throw new Error("Only numbers, operators and math functions are allowed.");
    const result = vm.runInNewContext(`with (Math) { (${expression}) }`, { Math }, { timeout: 500 });
    return String(result);
  },
};

export const timeTool: AgentTool = {
  name: "current_time",
  description: "Get the current date and time, optionally in a given IANA time zone such as Asia/Dubai.",
  input_schema: {
    type: "object",
    properties: { timezone: { type: "string", description: "IANA time zone, optional" } },
    required: [],
    additionalProperties: false,
  },
  async run({ timezone }) {
    const d = new Date();
    const local = d.toLocaleString("en-GB", { timeZone: timezone || undefined, dateStyle: "full", timeStyle: "long" });
    return `${local} (ISO UTC: ${d.toISOString()})`;
  },
};
