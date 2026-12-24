import vm from "node:vm";
import { loadMemory, saveMemory } from "../db";
import { compare } from "../compare";
import { getPath } from "../engine/expressions";
import type { ExecCtx, Executor } from "../engine/runner";
import type { Item } from "../types";
import { makeProvider, resolveModel, runAi } from "../ai/llm";
import { designTool, imageTool } from "../ai/designTools";
import { loadImage } from "../files";
import { APP_EXECUTORS } from "./appExecutors";
import { brandFrom, DESIGN_EXECUTORS, imageEngine } from "./designExecutors";
import { readEmail, sendWhatsApp } from "./messaging";
import { calculatorTool, httpTool, timeTool, type AgentTool } from "../ai/tools";

// What each node does when it runs. Keys must match `type` in catalog.ts.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run `fn` once per input item and collect results on the "main" output. */
async function eachItem(ctx: ExecCtx, fn: (p: Record<string, any>, item: Item, i: number) => Promise<Item | Item[]>) {
  const out: Item[] = [];
  const items = ctx.items.length ? ctx.items : [{}];
  for (let i = 0; i < items.length; i++) {
    const r = await fn(ctx.params(i), items[i], i);
    Array.isArray(r) ? out.push(...r) : out.push(r);
  }
  return { main: out };
}

const asObject = (v: any): Item => (v && typeof v === "object" && !Array.isArray(v) ? v : { value: v });

function credentialOrThrow(ctx: ExecCtx, id: string, label: string) {
  const c = ctx.credential(id);
  if (!c) throw new Error(`Choose a ${label} credential.`);
  return c.data;
}

const trigger: Executor = async (ctx) => {
  if (ctx.triggerItems?.length) return { main: ctx.triggerItems };
  if (ctx.node.type === "trigger.schedule") return { main: [{ timestamp: new Date().toISOString() }] };
  const data = ctx.params(0).testData;
  return { main: Array.isArray(data) ? data.map(asObject) : [asObject(data)] };
};

async function runCode(ctx: ExecCtx, code: string, scope: Record<string, any>) {
  const sandbox = vm.createContext({
    ...scope,
    $node: (name: string) => {
      const items = ctx.nodeItems(name);
      return { json: items[0] ?? {}, items };
    },
    console: { log: (...a: any[]) => ctx.log(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")) },
    fetch, URL, URLSearchParams, setTimeout, TextEncoder, TextDecoder, structuredClone,
  });
  const promise = vm.runInContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 5000 });
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise((_, rej) => (timer = setTimeout(() => rej(new Error("Code took longer than 60 seconds")), 60_000)));
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const AGENT_TOOLS: Record<string, AgentTool> = { toolHttp: httpTool, toolCalculator: calculatorTool, toolTime: timeTool };

const BUILTIN_EXECUTORS: Record<string, Executor> = {
  "trigger.manual": trigger,
  "trigger.webhook": trigger,
  "trigger.schedule": trigger,

  "core.http": (ctx) =>
    eachItem(ctx, async (p) => {
      const url = new URL(p.url);
      for (const [k, v] of Object.entries(p.query ?? {})) url.searchParams.set(k, String(v));
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(p.headers ?? {})) headers[k] = String(v);
      if (p.credential) {
        const c = credentialOrThrow(ctx, p.credential, "header auth");
        headers[c.name || "Authorization"] = c.value;
      }
      let body: string | undefined;
      const hasBody = !["GET", "HEAD"].includes(p.method) && p.body && Object.keys(p.body).length > 0;
      if (hasBody) {
        body = typeof p.body === "string" ? p.body : JSON.stringify(p.body);
        if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
      }
      const res = await fetch(url, { method: p.method, headers, body, signal: AbortSignal.timeout((p.timeoutSec || 30) * 1000) });
      const text = await res.text();
      let parsed: any = text;
      try {
        if (text && /json/.test(res.headers.get("content-type") ?? "") || /^\s*[\[{]/.test(text)) parsed = JSON.parse(text);
      } catch { /* keep text */ }
      if (!res.ok && !p.ignoreErrors) throw new Error(`HTTP ${res.status} from ${url.host}: ${text.slice(0, 300)}`);
      return { statusCode: res.status, body: parsed };
    }),

  "core.set": (ctx) =>
    eachItem(ctx, async (p, item) => {
      const fields = p.fields;
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new Error("Fields must be a JSON object.");
      return p.mode === "replace" ? fields : { ...item, ...fields };
    }),

  "core.if": async (ctx) => {
    const out = { true: [] as Item[], false: [] as Item[] };
    ctx.items.forEach((item, i) => {
      const p = ctx.params(i);
      (compare(p.operator, p.left, p.right) ? out.true : out.false).push(item);
    });
    return out;
  },

  // Router passes items on unchanged; each outgoing connection can have its own filter.
  "core.router": async (ctx) => ({ main: ctx.items }),

  "core.code": async (ctx) => {
    const { mode, code } = ctx.params(0);
    if (mode === "each") {
      const out: Item[] = [];
      for (const item of ctx.items) {
        const r = await runCode(ctx, code, { item: structuredClone(item), $json: structuredClone(item) });
        if (Array.isArray(r)) out.push(...r.map(asObject));
        else if (r !== undefined) out.push(asObject(r));
      }
      return { main: out };
    }
    const r = await runCode(ctx, code, { items: structuredClone(ctx.items) });
    if (r === undefined) throw new Error("Your code must `return` an array of items.");
    return { main: (Array.isArray(r) ? r : [r]).map(asObject) };
  },

  "core.splitOut": async (ctx) => {
    const { field } = ctx.params(0);
    const out: Item[] = [];
    for (const item of ctx.items) {
      const list = getPath(item, field);
      if (!Array.isArray(list)) throw new Error(`"${field}" is not a list on the input item.`);
      out.push(...list.map(asObject));
    }
    return { main: out };
  },

  "core.aggregate": async (ctx) => ({ main: [{ [ctx.params(0).field || "items"]: ctx.items }] }),

  "core.wait": async (ctx) => {
    const s = Math.min(300, Math.max(0, Number(ctx.params(0).seconds) || 0));
    await sleep(s * 1000);
    return { main: ctx.items };
  },

  "ai.llm": (ctx) =>
    eachItem(ctx, async (p) => {
      const provider = makeProvider(ctx.credential(p.credential));
      const r = await runAi(
        { provider, model: resolveModel(provider, p.model), system: p.system, effort: p.effort, maxTokens: p.maxTokens || 16000 },
        { prompt: String(p.prompt ?? ""), maxIterations: 1, log: ctx.log },
      );
      const out: Item = { text: r.text, model: r.model, usage: r.usage };
      if (p.parseJson) {
        const m = r.text.match(/```(?:json)?\s*([\s\S]*?)```/);
        try { out.json = JSON.parse(m ? m[1] : r.text); } catch { ctx.log("Answer was not valid JSON."); }
      }
      return out;
    }),

  "ai.agent": (ctx) =>
    eachItem(ctx, async (p) => {
      const provider = makeProvider(ctx.credential(p.credential));
      const tools = Object.entries(AGENT_TOOLS).filter(([k]) => p[k]).map(([, t]) => t);
      if (p.toolImage) {
        // One Gemini or OpenAI key can do both: reuse the agent's own connection when no image connection is picked.
        const imageCred = p.imageCredential || (provider.kind === "gemini" || provider.kind === "openai" ? p.credential : "");
        tools.push(imageTool(imageEngine(ctx, imageCred)));
      }
      if (p.toolDesign) tools.push(designTool(brandFrom(ctx, p.brandKit)));
      const window = Math.max(0, Number(p.memoryWindow) || 20);
      const memKey = p.memoryKey ? `${ctx.workflow.id}:${p.memoryKey}` : "";
      const history = memKey ? loadMemory(memKey).slice(-window) : [];
      const prompt = String(p.prompt ?? "");
      if (!prompt.trim()) throw new Error("The user message is empty. Check the expression in 'User message'.");
      const r = await runAi(
        { provider, model: resolveModel(provider, p.model), system: p.system, effort: p.effort, maxTokens: p.maxTokens || 16000 },
        { prompt, history, tools, webSearch: !!p.toolWebSearch, maxIterations: p.maxIterations || 10, log: ctx.log },
      );
      if (memKey) {
        const next = [...history, { role: "user" as const, content: prompt }, { role: "assistant" as const, content: r.text }];
        saveMemory(memKey, next.slice(-window));
      }
      return { text: r.text, steps: r.steps, model: r.model, usage: r.usage };
    }),

  "int.emailRead": readEmail,
  "int.whatsapp": sendWhatsApp,

  "int.email": (ctx) =>
    eachItem(ctx, async (p) => {
      const c = credentialOrThrow(ctx, p.credential, "SMTP");
      if (!p.to) throw new Error("'To' is empty.");
      const nodemailer = (await import("nodemailer")).default;
      const transport = nodemailer.createTransport({
        host: c.host,
        port: Number(c.port) || 587,
        secure: String(c.secure) === "true",
        auth: c.user ? { user: c.user, pass: c.pass } : undefined,
      });
      const links = String(p.attachments ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const attachments = await Promise.all(
        links.map(async (l, i) => {
          const f = await loadImage(l);
          return { filename: `attachment-${i + 1}.${f.mimeType.split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}`, content: f.buf, contentType: f.mimeType };
        }),
      );
      const info = await transport.sendMail({ from: c.from || c.user, to: p.to, subject: p.subject, text: p.text, html: p.html || undefined, attachments });
      return { sent: true, messageId: info.messageId, to: p.to };
    }),

  "int.slack": (ctx) =>
    eachItem(ctx, async (p) => {
      const c = credentialOrThrow(ctx, p.credential, "Slack webhook");
      const res = await fetch(c.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: p.text }) });
      if (!res.ok) throw new Error(`Slack returned ${res.status}: ${await res.text()}`);
      return { sent: true, text: p.text };
    }),
};

export const EXECUTORS: Record<string, Executor> = { ...BUILTIN_EXECUTORS, ...DESIGN_EXECUTORS, ...APP_EXECUTORS };
