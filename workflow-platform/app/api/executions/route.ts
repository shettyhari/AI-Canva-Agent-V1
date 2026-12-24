import { NextResponse } from "next/server";
import { listExecutions } from "@/lib/db";

export async function GET(req: Request) {
  const workflowId = new URL(req.url).searchParams.get("workflowId") ?? undefined;
  return NextResponse.json(listExecutions(workflowId));
}
