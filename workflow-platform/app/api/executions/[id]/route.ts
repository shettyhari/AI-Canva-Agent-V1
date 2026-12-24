import { NextResponse } from "next/server";
import { getExecution } from "@/lib/db";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ex = getExecution((await params).id);
  return ex ? NextResponse.json(ex) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
