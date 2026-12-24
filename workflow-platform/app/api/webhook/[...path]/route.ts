import { after, NextResponse } from "next/server";
import { listWorkflows } from "@/lib/db";
import { runWorkflow } from "@/lib/engine/runner";
import { webhookPath } from "@/lib/validate";

export const maxDuration = 300;

// Public endpoint: /api/webhook/<path> starts every active workflow whose Webhook node uses that path.
async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = webhookPath((await params).path.join("/"));
  const matches = listWorkflows().flatMap((wf) =>
    wf.active
      ? wf.graph.nodes
          .filter(
            (n) =>
              n.type === "trigger.webhook" &&
              webhookPath(n.params?.path) === path &&
              ["ANY", req.method].includes(String(n.params?.method ?? "POST")),
          )
          .map((node) => ({ wf, node }))
      : [],
  );
  if (!matches.length) {
    return NextResponse.json({ error: `No active workflow listens for ${req.method} /api/webhook/${path}` }, { status: 404 });
  }

  const url = new URL(req.url);
  const raw = ["GET", "HEAD"].includes(req.method) ? "" : await req.text();
  let body: any = raw;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return NextResponse.json({ error: "Body is not valid JSON" }, { status: 400 });
    }
  }
  else if (type.includes("application/x-www-form-urlencoded")) body = Object.fromEntries(new URLSearchParams(raw));
  const item = {
    body,
    query: Object.fromEntries(url.searchParams),
    headers: Object.fromEntries([...req.headers].filter(([k]) => !["cookie", "authorization"].includes(k))),
    method: req.method,
  };

  const { wf, node } = matches[0];
  if (node.params?.respond === "lastNode") {
    const { execution, lastOutput } = await runWorkflow(wf, { trigger: "webhook", startNodeId: node.id, triggerItems: [item] });
    if (execution.status === "error") return NextResponse.json({ error: execution.error, executionId: execution.id }, { status: 500 });
    return NextResponse.json(lastOutput.length === 1 ? lastOutput[0] : lastOutput);
  }
  after(() =>
    Promise.all(
      matches.map(({ wf, node }) => runWorkflow(wf, { trigger: "webhook", startNodeId: node.id, triggerItems: [item] })),
    ).catch((e) => console.error("[webhook]", e)),
  );
  return NextResponse.json({ accepted: true, workflows: matches.length }, { status: 202 });
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
