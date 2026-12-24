import { createExecution, finishExecution, getCredentialData, getExecution, getNodeState, setNodeState } from "../db";
import { NODE_DEF_MAP, type NodeDef } from "../nodes/catalog";
import { EXECUTORS } from "../nodes/executors";
import type { Execution, Item, NodeRunResult, Workflow, WorkflowNode } from "../types";
import { compare } from "../compare";
import { resolveField, resolveString, type ExprContext } from "./expressions";

export interface ExecCtx {
  node: WorkflowNode;
  def: NodeDef;
  workflow: Workflow;
  executionId: string;
  /** Input items. For the trigger node: items handed in by the webhook/scheduler, or undefined on manual runs. */
  items: Item[];
  isStart: boolean;
  triggerItems?: Item[];
  /** Parameters with expressions resolved against item `i`. */
  params: (i: number) => Record<string, any>;
  credential: (id: string) => { type: string; data: Record<string, any> } | null;
  nodeItems: (name: string) => Item[];
  exprContext: (i: number) => ExprContext;
  log: (msg: string) => void;
  trigger: RunOptions["trigger"];
  /** Small memory kept between runs. Manual test runs read it but don't change it. */
  state: { get: () => any; set: (value: unknown) => void };
}

export type Executor = (ctx: ExecCtx) => Promise<Record<string, Item[]>>;

export interface RunOptions {
  trigger: "manual" | "webhook" | "schedule";
  startNodeId?: string;
  triggerItems?: Item[];
}

export interface RunResult {
  execution: Execution;
  lastOutput: Item[];
}

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runWorkflow(workflow: Workflow, opts: RunOptions): Promise<RunResult> {
  const execution = createExecution(workflow.id, opts.trigger);
  const results: NodeRunResult[] = [];
  const { nodes, edges } = workflow.graph;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const outputs = new Map<string, Record<string, Item[]>>();
  let lastOutput: Item[] = [];

  const fail = (msg: string): RunResult => {
    finishExecution(execution.id, "error", results, msg);
    return { execution: getExecution(execution.id)!, lastOutput };
  };

  // 1. Pick the trigger to start from.
  const start =
    (opts.startNodeId && byId.get(opts.startNodeId)) ||
    nodes.find((n) => NODE_DEF_MAP[n.type]?.isTrigger);
  if (!start) return fail("Add a trigger node (Manual, Webhook or Schedule) to start the workflow.");

  // 2. Nodes reachable from the trigger, in dependency order (Kahn's algorithm).
  const reachable = new Set<string>([start.id]);
  const queue = [start.id];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) if (e.source === id && byId.has(e.target) && !reachable.has(e.target)) {
      reachable.add(e.target);
      queue.push(e.target);
    }
  }
  const sub = edges.filter((e) => reachable.has(e.source) && reachable.has(e.target));
  const indeg = new Map([...reachable].map((id) => [id, 0]));
  for (const e of sub) indeg.set(e.target, indeg.get(e.target)! + 1);
  const ready = [...reachable].filter((id) => indeg.get(id) === 0);
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const e of sub) if (e.source === id) {
      indeg.set(e.target, indeg.get(e.target)! - 1);
      if (indeg.get(e.target) === 0) ready.push(e.target);
    }
  }
  if (order.length !== reachable.size) return fail("The workflow has a loop. Loops are not supported yet; remove the connection that goes backwards.");

  const nameToId = new Map(nodes.map((n) => [n.name, n.id]));
  const nodeItems = (name: string): Item[] => {
    const id = nameToId.get(name);
    if (!id) throw new Error(`No node named "${name}"`);
    const out = outputs.get(id);
    if (!out) return [];
    return Object.values(out).flat();
  };

  const contextFor = (items: Item[], i: number): ExprContext => ({
    $json: items[i] ?? {},
    $items: items,
    $itemIndex: i,
    $node: (name: string) => {
      const list = nodeItems(name);
      return { json: list[0] ?? {}, items: list };
    },
    $now: new Date().toISOString(),
    $today: new Date().toISOString().slice(0, 10),
    $workflow: { id: workflow.id, name: workflow.name },
    $execution: { id: execution.id },
  });

  // 3. Run each node.
  for (const id of order) {
    const node = byId.get(id)!;
    const def = NODE_DEF_MAP[node.type];
    const base: NodeRunResult = { nodeId: id, nodeName: node.name, nodeType: node.type, status: "skipped" };
    if (!def || !EXECUTORS[node.type]) {
      results.push({ ...base, status: "error", error: `Unknown node type "${node.type}"` });
      return fail(`Unknown node type "${node.type}"`);
    }

    const isStart = id === start.id;
    let items: Item[] = [];
    if (!isStart) {
      for (const e of sub) {
        if (e.target !== id) continue;
        const incoming = outputs.get(e.source)?.[e.sourceHandle || "main"] ?? [];
        if (!e.filter?.operator) {
          items.push(...incoming);
          continue;
        }
        // Connection filter: only items that match pass through.
        try {
          incoming.forEach((item, i) => {
            const c = contextFor(incoming, i);
            const left = resolveString(String(e.filter!.left ?? ""), c);
            const right = resolveString(String(e.filter!.right ?? ""), c);
            if (compare(e.filter!.operator, left, right)) items.push(item);
          });
        } catch (err: any) {
          results.push({ ...base, status: "error", error: `Filter "${e.filter.label || "filter"}": ${err.message}` });
          return fail(`Filter before ${node.name}: ${err.message}`);
        }
      }
      if (items.length === 0) {
        results.push(base); // branch not taken
        continue;
      }
    }

    const logs: string[] = [];
    const exprContext = (i: number) => contextFor(items, i);
    const ctx: ExecCtx = {
      node, def, workflow, items, isStart,
      executionId: execution.id,
      triggerItems: isStart ? opts.triggerItems : undefined,
      exprContext,
      params: (i) => {
        const c = exprContext(i);
        return Object.fromEntries(def.fields.map((f) => [f.key, resolveField(f, node.params?.[f.key], c)]));
      },
      credential: (credId) => (credId ? getCredentialData(credId) : null),
      nodeItems,
      log: (m) => logs.push(m),
      trigger: opts.trigger,
      state: {
        get: () => getNodeState(`${workflow.id}:${id}`),
        set: (v) => {
          if (opts.trigger === "manual") logs.push("Test run: the 'last checked' position was not moved.");
          else setNodeState(`${workflow.id}:${id}`, v);
        },
      },
    };

    const startedAt = new Date();
    const attempts = 1 + Math.max(0, Math.min(5, Number(node.settings?.retries) || 0));
    let out: Record<string, Item[]> | null = null;
    let error = "";
    for (let a = 1; a <= attempts; a++) {
      try {
        out = clone(await EXECUTORS[node.type](ctx));
        break;
      } catch (e: any) {
        error = e?.message ?? String(e);
        if (a < attempts) {
          logs.push(`Attempt ${a} failed: ${error}. Retrying...`);
          await sleep(Number(node.settings?.retryDelayMs) || 1000);
        }
      }
    }
    const timing = { startedAt: startedAt.toISOString(), durationMs: Date.now() - startedAt.getTime() };

    if (out) {
      outputs.set(id, out);
      results.push({ ...base, ...timing, status: "success", input: isStart ? undefined : items, output: out, logs });
      const flat = Object.values(out).flat();
      if (flat.length) lastOutput = flat;
      continue;
    }
    if (node.settings?.continueOnFail) {
      const errOut = { [def.outputs[0]]: [{ error }] };
      outputs.set(id, errOut);
      results.push({ ...base, ...timing, status: "error", input: items, output: errOut, error, logs });
      continue;
    }
    results.push({ ...base, ...timing, status: "error", input: isStart ? undefined : items, error, logs });
    return fail(`${node.name}: ${error}`);
  }

  finishExecution(execution.id, "success", results);
  return { execution: getExecution(execution.id)!, lastOutput };
}
