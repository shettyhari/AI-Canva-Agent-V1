import Anthropic from "@anthropic-ai/sdk";
import type { MemoryMessage } from "../db";
import type { AgentTool } from "./tools";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
export const DEFAULT_GEMINI_TEXT_MODEL = "gemini-4-hydrogen";
export const DEFAULT_OPENAI_MODEL = "gpt-6.2-astra";

// Models that support the server-side refusal fallback (another model answers if this one declines).
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
// Older models that reject the `effort` setting.
const NO_EFFORT = /claude-(3|haiku-4|sonnet-4-5|opus-4-1|opus-4-0|sonnet-4-0)/;

export type Provider =
  | { kind: "anthropic"; apiKey?: string }
  | { kind: "openai"; apiKey: string; baseUrl: string }
  | { kind: "gemini"; apiKey: string };

export interface AiConfig {
  provider: Provider;
  model: string;
  system: string;
  effort: "low" | "medium" | "high";
  maxTokens: number;
}

export interface AgentStep {
  tool: string;
  input: any;
  output: string;
  isError?: boolean;
}

export interface AiResult {
  text: string;
  model: string;
  steps: AgentStep[];
  usage: { inputTokens: number; outputTokens: number };
  stopReason?: string;
}

export function makeProvider(cred: { type: string; data: Record<string, any> } | null): Provider {
  if (!cred) return { kind: "anthropic" };
  if (cred.type === "anthropic") return { kind: "anthropic", apiKey: cred.data.apiKey };
  if (cred.type === "openai")
    return { kind: "openai", apiKey: cred.data.apiKey, baseUrl: (cred.data.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "") };
  if (cred.type === "gemini") return { kind: "gemini", apiKey: cred.data.apiKey };
  throw new Error(`Credential type "${cred.type}" is not an AI provider.`);
}

export function resolveModel(provider: Provider, model: string): string {
  if (model) return model;
  if (provider.kind === "anthropic") return DEFAULT_CLAUDE_MODEL;
  if (provider.kind === "gemini") return DEFAULT_GEMINI_TEXT_MODEL;
  return DEFAULT_OPENAI_MODEL;
}

interface RunInput {
  prompt: string;
  history?: MemoryMessage[];
  tools?: AgentTool[];
  webSearch?: boolean;
  maxIterations?: number;
  log?: (m: string) => void;
}

/** One prompt in, one answer out. With tools it becomes an agent loop. */
export async function runAi(cfg: AiConfig, input: RunInput): Promise<AiResult> {
  if (cfg.provider.kind === "openai") return runOpenAI(cfg, input);
  if (cfg.provider.kind === "gemini") return runGemini(cfg, input);
  try {
    return await runClaude(cfg, input);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || /resolve authentication/i.test(String((e as Error)?.message))) {
      throw new Error(
        "No valid Anthropic API key. Add an Anthropic (Claude) connection on the Connections page and select it in this module, or set ANTHROPIC_API_KEY on the server.",
      );
    }
    if (e instanceof Anthropic.RateLimitError) throw new Error("Anthropic rate limit reached. Try again shortly or add retries to this node.");
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status ?? ""}: ${e.message}`);
    throw e;
  }
}

async function runTool(tools: AgentTool[], name: string, args: any, steps: AgentStep[]): Promise<{ text: string; isError: boolean }> {
  const tool = tools.find((t) => t.name === name);
  try {
    if (!tool) throw new Error(`Unknown tool ${name}`);
    const text = await tool.run(args ?? {});
    steps.push({ tool: name, input: args, output: text.slice(0, 2000) });
    return { text, isError: false };
  } catch (e: any) {
    const text = `Error: ${e?.message ?? e}`;
    steps.push({ tool: name, input: args, output: text, isError: true });
    return { text, isError: true };
  }
}

// ---------------- Claude (Anthropic SDK) ----------------

async function runClaude(cfg: AiConfig, input: RunInput): Promise<AiResult> {
  const provider = cfg.provider as Extract<Provider, { kind: "anthropic" }>;
  // No key given: the SDK falls back to ANTHROPIC_API_KEY or an `ant auth login` profile.
  const client = provider.apiKey ? new Anthropic({ apiKey: provider.apiKey }) : new Anthropic();
  const tools: any[] = (input.tools ?? []).map(({ name, description, input_schema }) => ({ name, description, input_schema }));
  if (input.webSearch) tools.push({ type: "web_search_20260209", name: "web_search", max_uses: 5 });

  const messages: any[] = [...(input.history ?? []), { role: "user", content: input.prompt }];
  const steps: AgentStep[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const maxIterations = Math.max(1, input.maxIterations ?? 10);
  let text = "";
  let stopReason = "";
  let model = cfg.model;

  for (let i = 0; i < maxIterations; i++) {
    const params: any = {
      model: cfg.model,
      max_tokens: cfg.maxTokens,
      system: cfg.system || undefined,
      messages,
      ...(tools.length ? { tools } : {}),
      ...(NO_EFFORT.test(cfg.model) ? {} : { output_config: { effort: cfg.effort } }),
    };
    const res: any = FALLBACK_MODELS.has(cfg.model)
      ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" })
      : await client.messages.create(params);

    usage.inputTokens += res.usage?.input_tokens ?? 0;
    usage.outputTokens += res.usage?.output_tokens ?? 0;
    stopReason = res.stop_reason;
    model = res.model ?? model;

    if (res.stop_reason === "refusal") {
      throw new Error(`Claude declined this request (${res.stop_details?.category ?? "refusal"}). ${res.stop_details?.explanation ?? ""}`.trim());
    }

    // Keep the full content (including thinking blocks) so the next round is valid.
    messages.push({ role: "assistant", content: res.content });
    text = res.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");

    for (const b of res.content) {
      if (b.type === "server_tool_use") steps.push({ tool: b.name, input: b.input, output: "(ran on Anthropic's servers)" });
    }

    if (res.stop_reason === "pause_turn") continue; // long server-tool turn; send it back to continue
    if (res.stop_reason !== "tool_use") break;

    const calls = res.content.filter((b: any) => b.type === "tool_use");
    const results = await Promise.all(
      calls.map(async (c: any) => {
        input.log?.(`Tool ${c.name}(${JSON.stringify(c.input).slice(0, 200)})`);
        const r = await runTool(input.tools ?? [], c.name, c.input, steps);
        return { type: "tool_result", tool_use_id: c.id, content: r.text, ...(r.isError ? { is_error: true } : {}) };
      }),
    );
    messages.push({ role: "user", content: results }); // all results in one message
    if (i === maxIterations - 1) input.log?.(`Stopped after ${maxIterations} tool rounds.`);
  }
  if (stopReason === "max_tokens") input.log?.("The answer hit the max output tokens limit and may be cut off.");
  return { text, model, steps, usage, stopReason };
}

// ---------------- OpenAI (Chat Completions over HTTP) ----------------

async function runOpenAI(cfg: AiConfig, input: RunInput): Promise<AiResult> {
  const provider = cfg.provider as Extract<Provider, { kind: "openai" }>;
  if (input.webSearch) input.log?.("Web search is only available with Claude; skipped.");
  const tools = (input.tools ?? []).map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
  const messages: any[] = [
    ...(cfg.system ? [{ role: "system", content: cfg.system }] : []),
    ...(input.history ?? []),
    { role: "user", content: input.prompt },
  ];
  const steps: AgentStep[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let text = "";
  let stopReason = "";
  let model = cfg.model;
  let triedFallback = false;

  for (let i = 0; i < Math.max(1, input.maxIterations ?? 10); i++) {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${provider.apiKey.trim()}` },
      body: JSON.stringify({
        model,
        messages,
        max_completion_tokens: cfg.maxTokens,
        ...(tools.length ? { tools } : {}),
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg: string = data?.error?.message ?? JSON.stringify(data).slice(0, 300);
      // The model may not exist on this account: pick the best chat model the key can use, once.
      const missing =
        res.status === 404 ||
        /^(model_not_found|invalid_model)/.test(String(data?.error?.code ?? "")) ||
        /(invalid model|model .*(does not exist|not found|not supported)|unknown model)/i.test(msg);
      if (missing && !triedFallback) {
        triedFallback = true;
        const best = await bestOpenAIModel(provider);
        if (best) { input.log?.(`${model} is not available on this account; using ${best}.`); model = best; i--; continue; }
      }
      if (res.status === 401) throw new Error("OpenAI: the API key is wrong. Check your OpenAI connection.");
      if (res.status === 429) throw new Error(`OpenAI: rate limit or no credit left (${msg}). Check Billing in your OpenAI account.`);
      if (missing) throw new Error(`OpenAI: the model "${model}" is not available on your account. Enter another model name in Model.`);
      throw new Error(`OpenAI error ${res.status}: ${msg}`);
    }
    usage.inputTokens += data.usage?.prompt_tokens ?? 0;
    usage.outputTokens += data.usage?.completion_tokens ?? 0;
    model = data.model ?? model;
    const choice = data.choices?.[0];
    stopReason = choice?.finish_reason;
    const msg = choice?.message ?? {};
    messages.push(msg);
    text = msg.content ?? "";
    if (!msg.tool_calls?.length) break;
    for (const call of msg.tool_calls) {
      let args: any = {};
      try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* handled as tool error */ }
      input.log?.(`Tool ${call.function.name}(${String(call.function.arguments).slice(0, 200)})`);
      const r = await runTool(input.tools ?? [], call.function.name, args, steps);
      messages.push({ role: "tool", tool_call_id: call.id, content: r.text });
    }
  }
  return { text, model, steps, usage, stopReason };
}

// ---------------- Google Gemini (generateContent over HTTP) ----------------
// Docs: https://ai.google.dev/gemini-api/docs/function-calling
// The model's turn is sent back exactly as received, so Gemini 3+ thought signatures are kept.

/** Gemini accepts an OpenAPI-style subset of JSON Schema: drop the keys it rejects. */
function geminiSchema(s: any): any {
  if (Array.isArray(s)) return s.map(geminiSchema);
  if (!s || typeof s !== "object") return s;
  const out: any = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "additionalProperties" || k === "$schema") continue;
    out[k] = k === "properties" ? Object.fromEntries(Object.entries(v as any).map(([pk, pv]) => [pk, geminiSchema(pv)])) : geminiSchema(v);
  }
  return out;
}

async function runGemini(cfg: AiConfig, input: RunInput): Promise<AiResult> {
  const provider = cfg.provider as Extract<Provider, { kind: "gemini" }>;
  if (input.webSearch) input.log?.("Web search is only available with Claude; skipped.");
  const decls = (input.tools ?? []).map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.input_schema) }));
  const contents: any[] = [
    ...(input.history ?? []).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    { role: "user", parts: [{ text: input.prompt }] },
  ];
  const steps: AgentStep[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  let text = "";
  let stopReason = "";
  const maxIterations = Math.max(1, input.maxIterations ?? 10);

  for (let i = 0; i < maxIterations; i++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": provider.apiKey.trim() },
      body: JSON.stringify({
        ...(cfg.system ? { systemInstruction: { parts: [{ text: cfg.system }] } } : {}),
        contents,
        ...(decls.length ? { tools: [{ functionDeclarations: decls }] } : {}),
        generationConfig: { maxOutputTokens: cfg.maxTokens },
      }),
      signal: AbortSignal.timeout(300_000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg: string = data?.error?.message ?? res.statusText;
      if (/api key not valid|API_KEY_INVALID/i.test(msg)) throw new Error("Gemini: the API key is wrong. Check your Google Gemini connection.");
      if (res.status === 404) throw new Error(`Gemini: the model "${cfg.model}" was not found. Leave Model empty for the default, or enter another Gemini model name.`);
      if (res.status === 429) throw new Error(`Gemini: rate limit or quota reached (${msg}). Wait a minute, or turn on billing in Google AI Studio.`);
      throw new Error(`Gemini error ${res.status}: ${msg}`);
    }
    usage.inputTokens += data.usageMetadata?.promptTokenCount ?? 0;
    usage.outputTokens += (data.usageMetadata?.candidatesTokenCount ?? 0) + (data.usageMetadata?.thoughtsTokenCount ?? 0);
    const cand = data.candidates?.[0];
    stopReason = cand?.finishReason ?? data.promptFeedback?.blockReason ?? "";
    const content = cand?.content;
    if (!content?.parts?.length) {
      if (stopReason && stopReason !== "STOP") throw new Error(`Gemini stopped without an answer (${stopReason}).`);
      break;
    }
    contents.push({ role: "model", parts: content.parts }); // unchanged, keeps thought signatures
    text = content.parts.filter((p: any) => typeof p.text === "string" && !p.thought).map((p: any) => p.text).join("");
    const calls = content.parts.filter((p: any) => p.functionCall).map((p: any) => p.functionCall);
    if (!calls.length) break;
    const results = await Promise.all(
      calls.map(async (c: any) => {
        input.log?.(`Tool ${c.name}(${JSON.stringify(c.args ?? {}).slice(0, 200)})`);
        const r = await runTool(input.tools ?? [], c.name, c.args ?? {}, steps);
        return { functionResponse: { name: c.name, ...(c.id ? { id: c.id } : {}), response: r.isError ? { error: r.text } : { result: r.text } } };
      }),
    );
    contents.push({ role: "user", parts: results });
    if (i === maxIterations - 1) input.log?.(`Stopped after ${maxIterations} tool rounds.`);
  }
  if (stopReason === "MAX_TOKENS") input.log?.("The answer hit the max output tokens limit and may be cut off.");
  return { text, model: cfg.model, steps, usage, stopReason };
}

/** The newest general chat model the key can use (skips image, audio, embedding… models). */
async function bestOpenAIModel(provider: Extract<Provider, { kind: "openai" }>): Promise<string | undefined> {
  try {
    const r = await fetch(`${provider.baseUrl}/models`, { headers: { authorization: `Bearer ${provider.apiKey.trim()}` } });
    const ids: string[] = ((await r.json())?.data ?? []).map((m: any) => String(m.id));
    const chat = ids.filter((id) => /^(gpt-\d|o\d)/.test(id) && !/(image|audio|realtime|transcribe|tts|search|embedding|instruct|codex|preview|\d{4}-\d\d-\d\d)/.test(id));
    const score = (id: string) => {
      const v = parseFloat(id.match(/\d+(\.\d+)?/)?.[0] ?? "0");
      const small = /(mini|nano|luna|lite)/.test(id) ? -0.5 : 0;
      return (id.startsWith("gpt-") ? v : v - 3) + small;
    };
    return chat.sort((a, b) => score(b) - score(a))[0];
  } catch {
    return undefined;
  }
}
