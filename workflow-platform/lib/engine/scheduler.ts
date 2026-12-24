import { Cron } from "croner";
import { getWorkflow, listWorkflows } from "../db";
import { runWorkflow } from "./runner";

// Keeps one cron job per Schedule node of every active workflow.
// Runs inside the web server process, so keep a single server instance (or move this to a worker).

const g = globalThis as unknown as { __wfCrons?: Cron[] };

export function reloadSchedules() {
  for (const job of g.__wfCrons ?? []) job.stop();
  g.__wfCrons = [];
  for (const wf of listWorkflows()) {
    if (!wf.active) continue;
    for (const node of wf.graph.nodes) {
      if (node.type !== "trigger.schedule") continue;
      const expr = String(node.params?.cron ?? "").trim();
      if (!expr) continue;
      try {
        const job = new Cron(expr, { timezone: node.params?.timezone || undefined, protect: true }, async () => {
          const current = getWorkflow(wf.id);
          if (!current?.active) return;
          await runWorkflow(current, { trigger: "schedule", startNodeId: node.id }).catch((e) =>
            console.error(`[schedule] ${wf.name}:`, e),
          );
        });
        g.__wfCrons.push(job);
      } catch (e: any) {
        console.error(`[schedule] Invalid cron "${expr}" in "${wf.name}": ${e.message}`);
      }
    }
  }
  console.log(`[schedule] ${g.__wfCrons.length} schedule(s) active`);
}

export function validateCron(expr: string): string | null {
  try {
    new Cron(expr, { paused: true }).stop();
    return null;
  } catch (e: any) {
    return e.message;
  }
}
