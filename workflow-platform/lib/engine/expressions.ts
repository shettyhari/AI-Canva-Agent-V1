import vm from "node:vm";
import type { FieldDef } from "../nodes/catalog";
import type { Item } from "../types";

// Expressions: any text field can contain {{ ... }} with JavaScript, e.g.
//   {{ $json.email }}   {{ $node("HTTP Request").json.body.id }}   {{ $now }}
// Note: node:vm is not a security sandbox. This is fine for a trusted internal team;
// run untrusted users' code in an isolated worker/container instead.

export interface ExprContext {
  $json: Item;
  $items: Item[];
  $itemIndex: number;
  $node: (name: string) => { json: Item; items: Item[] };
  $now: string;
  $today: string;
  $workflow: { id: string; name: string };
  $execution: { id: string };
}

const EXPR = /\{\{([\s\S]+?)\}\}/g;
const SINGLE = /^\s*\{\{([\s\S]+?)\}\}\s*$/;

const SAFE_GLOBALS = {
  JSON, Math, Date, String, Number, Boolean, Array, Object, RegExp,
  parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
};

export function evaluate(code: string, ctx: ExprContext): any {
  try {
    return vm.runInNewContext(`(${code})`, { ...SAFE_GLOBALS, ...ctx }, { timeout: 1000 });
  } catch (e: any) {
    throw new Error(`Expression {{${code}}} failed: ${e?.message ?? e}`);
  }
}

export function hasExpression(v: unknown): v is string {
  return typeof v === "string" && v.includes("{{");
}

function toText(v: any): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** True if position `pos` in `s` is inside a JSON string literal. */
function insideJsonString(s: string, pos: number): boolean {
  let inside = false;
  for (let i = 0; i < pos; i++) {
    if (s[i] === "\\") { i++; continue; }
    if (s[i] === '"') inside = !inside;
  }
  return inside;
}

/** Replace {{ }} in a string. A string that is only one expression keeps the value's type. */
export function resolveString(template: string, ctx: ExprContext, mode: "text" | "json" = "text"): any {
  if (!hasExpression(template)) return template;
  const single = template.match(SINGLE);
  if (single && mode === "text" && !single[1].includes("}}")) return evaluate(single[1], ctx);
  return template.replace(EXPR, (_m, code: string, offset: number) => {
    const v = evaluate(code, ctx);
    if (mode === "text") return toText(v);
    if (insideJsonString(template, offset)) return JSON.stringify(toText(v)).slice(1, -1);
    return v === undefined ? "null" : JSON.stringify(v);
  });
}

export function resolveField(field: FieldDef, value: any, ctx: ExprContext): any {
  if (value === undefined || value === null) value = field.default;
  switch (field.type) {
    case "credential":
    case "select":
      return value;
    case "boolean":
      if (typeof value === "string") return String(resolveString(value, ctx)) === "true";
      return !!value;
    case "number": {
      const v = field.noExpressions ? value : resolveString(String(value ?? ""), ctx);
      if (v === "" || v === undefined || v === null) return field.default;
      const n = Number(v);
      if (Number.isNaN(n)) throw new Error(`"${field.label}" must be a number, got: ${v}`);
      return n;
    }
    case "json": {
      if (value && typeof value === "object") return value;
      const text = field.noExpressions ? String(value ?? "") : resolveString(String(value ?? ""), ctx, "json");
      if (!String(text).trim()) return {};
      try {
        return JSON.parse(text);
      } catch (e: any) {
        throw new Error(`"${field.label}" is not valid JSON after expressions: ${e.message}\n${String(text).slice(0, 300)}`);
      }
    }
    default:
      return field.noExpressions ? value : resolveString(String(value ?? ""), ctx);
  }
}

/** Read a dot path like "body.results.0.id". */
export function getPath(obj: any, path: string): any {
  if (!path) return obj;
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
