import fs from "node:fs";
import path from "node:path";
import { FILE_NAME, FILES_DIR, MIME } from "@/lib/files";

// Public file links for images made by workflows (so Slack, WhatsApp, email etc. can show them).
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!FILE_NAME.test(name)) return new Response("Not found", { status: 404 });
  const file = path.join(FILES_DIR, name);
  if (!fs.existsSync(file)) return new Response("Not found", { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: {
      "content-type": MIME[name.split(".").pop()!] ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      ...(name.endsWith(".svg") ? { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } : {}),
    },
  });
}
