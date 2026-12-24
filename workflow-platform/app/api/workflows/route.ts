import { NextResponse } from "next/server";
import { createWorkflow, listWorkflows } from "@/lib/db";
import { validateGraph } from "@/lib/validate";
import type { WorkflowGraph } from "@/lib/types";

export async function GET() {
  const list = listWorkflows().map((w) => ({
    id: w.id,
    name: w.name,
    active: w.active,
    updatedAt: w.updatedAt,
    nodeCount: w.graph.nodes.length,
    modules: [...w.graph.nodes].sort((x, y) => x.position.x - y.position.x).map((n) => n.type),
    triggers: [...new Set(w.graph.nodes.filter((n) => n.type.startsWith("trigger.")).map((n) => n.type.slice(8)))],
  }));
  return NextResponse.json(list);
}

const blank: WorkflowGraph = {
  nodes: [{ id: "trigger", type: "trigger.manual", name: "Start", position: { x: 0, y: 0 }, params: { testData: "{}" } }],
  edges: [],
};

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const graph: WorkflowGraph = body.graph ?? blank;
  const errors = validateGraph(graph, "", false);
  if (errors.length) return NextResponse.json({ error: errors.join("\n") }, { status: 400 });
  return NextResponse.json(createWorkflow(String(body.name || "Untitled workflow"), graph), { status: 201 });
}
