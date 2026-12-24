import { NextResponse } from "next/server";
import { deleteWorkflow, getWorkflow, updateWorkflow } from "@/lib/db";
import { reloadSchedules } from "@/lib/engine/scheduler";
import { validateGraph } from "@/lib/validate";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const wf = getWorkflow((await params).id);
  return wf ? NextResponse.json(wf) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  const cur = getWorkflow(id);
  if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json();
  const next = {
    name: body.name !== undefined ? String(body.name).trim() || "Untitled workflow" : cur.name,
    active: body.active !== undefined ? !!body.active : cur.active,
    graph: body.graph ?? cur.graph,
  };
  const errors = validateGraph(next.graph, id, next.active);
  if (errors.length) return NextResponse.json({ error: errors.join("\n") }, { status: 400 });
  const wf = updateWorkflow(id, next);
  reloadSchedules();
  return NextResponse.json(wf);
}

export async function DELETE(_req: Request, { params }: Ctx) {
  deleteWorkflow((await params).id);
  reloadSchedules();
  return NextResponse.json({ ok: true });
}
