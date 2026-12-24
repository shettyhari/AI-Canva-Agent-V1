import { NextResponse } from "next/server";
import { deleteCredential } from "@/lib/db";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  deleteCredential((await params).id);
  return NextResponse.json({ ok: true });
}
