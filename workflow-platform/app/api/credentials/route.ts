import { NextResponse } from "next/server";
import { createCredential, listCredentials } from "@/lib/db";
import { CREDENTIAL_TYPES } from "@/lib/nodes/catalog";

// Secrets are encrypted in the database and never sent back to the browser.
export async function GET() {
  return NextResponse.json(listCredentials());
}

export async function POST(req: Request) {
  const { name, type, data } = await req.json();
  const def = CREDENTIAL_TYPES.find((t) => t.type === type);
  if (!def || def.oauth) return NextResponse.json({ error: "Unknown credential type" }, { status: 400 });
  if (!String(name ?? "").trim()) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const clean = Object.fromEntries(def.fields.map((f) => [f.key, String(data?.[f.key] ?? f.default ?? "")]));
  return NextResponse.json(createCredential(String(name).trim(), type, clean), { status: 201 });
}
