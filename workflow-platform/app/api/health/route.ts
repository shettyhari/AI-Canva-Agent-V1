import { NextResponse } from "next/server";
import { listWorkflows } from "@/lib/db";
import { authEnabled } from "@/lib/secret";

// Used by Railway to check the app is up (opens the database too).
// Also says whether the login is on and where data is stored, without revealing any value.
export async function GET() {
  const info = {
    login: authEnabled() ? "on" : "off (APP_PASSWORD is not set)",
    secret: process.env.APP_SECRET ? "from APP_SECRET" : "generated in the data folder",
    storage: process.env.DATA_DIR ? "DATA_DIR" : process.env.RAILWAY_VOLUME_MOUNT_PATH ? "Railway volume" : "app folder (not persistent!)",
  };
  try {
    listWorkflows();
    return NextResponse.json({ ok: true, ...info });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message, ...info }, { status: 500 });
  }
}
