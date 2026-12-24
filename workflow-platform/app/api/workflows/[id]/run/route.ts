import { NextResponse } from "next/server";
import { getWorkflow } from "@/lib/db";
import { runWorkflow } from "@/lib/engine/runner";

export const maxDuration = 300;

// Run from the editor. Uses the graph sent by the editor, so unsaved changes can be tested.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const wf = getWorkflow((await params).id);
  if (!wf) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const { execution } = await runWorkflow(
    { ...wf, graph: body.graph ?? wf.graph },
    { trigger: "manual", startNodeId: body.startNodeId },
  );
  return NextResponse.json(execution);
}
