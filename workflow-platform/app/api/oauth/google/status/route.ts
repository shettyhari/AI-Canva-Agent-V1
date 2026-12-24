import { NextResponse } from "next/server";
import { appOrigin, googleApp, redirectUri } from "@/lib/google";

export async function GET(req: Request) {
  const app = googleApp();
  return NextResponse.json({ configured: !!app, source: app?.source ?? null, redirectUri: redirectUri(appOrigin(req)) });
}
