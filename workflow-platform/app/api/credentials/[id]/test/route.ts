import { NextResponse } from "next/server";
import { testConnection } from "@/lib/testConnection";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return NextResponse.json(await testConnection((await params).id));
}
