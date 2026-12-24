import { listWorkflows } from "./db";
import { validateCron } from "./engine/scheduler";
import { NODE_DEF_MAP } from "./nodes/catalog";
import type { WorkflowGraph } from "./types";

export const webhookPath = (p: unknown) => String(p ?? "").trim().replace(/^\/+|\/+$/g, "");

/** Returns a list of problems that block saving. */
export function validateGraph(graph: WorkflowGraph, workflowId: string, active: boolean): string[] {
  const errors: string[] = [];
  if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return ["Invalid workflow data."];
  const names = new Set<string>();
  for (const n of graph.nodes) {
    if (!NODE_DEF_MAP[n.type]) errors.push(`Unknown node type "${n.type}".`);
    if (!n.name?.trim()) errors.push("Every node needs a name.");
    if (names.has(n.name)) errors.push(`Two nodes are named "${n.name}". Names must be unique.`);
    names.add(n.name);
    if (n.type === "trigger.schedule") {
      const err = validateCron(String(n.params?.cron ?? ""));
      if (err) errors.push(`${n.name}: invalid cron expression (${err}).`);
    }
    if (n.type === "trigger.webhook") {
      const path = webhookPath(n.params?.path);
      if (!/^[A-Za-z0-9_\-/]+$/.test(path)) errors.push(`${n.name}: webhook path may only use letters, numbers, - _ and /.`);
      if (active) {
        for (const other of listWorkflows()) {
          if (other.id === workflowId || !other.active) continue;
          if (other.graph.nodes.some((o) => o.type === "trigger.webhook" && webhookPath(o.params?.path) === path))
            errors.push(`${n.name}: path "${path}" is already used by active workflow "${other.name}".`);
        }
      }
    }
  }
  return errors;
}
