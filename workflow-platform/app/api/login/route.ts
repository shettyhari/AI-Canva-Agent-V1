import { NextResponse } from "next/server";
import { authEnabled, safeEqual, sessionToken } from "@/lib/secret";

export async function POST(req: Request) {
  const { password } = await req.json().catch(() => ({ password: "" }));
  if (authEnabled() && !safeEqual(String(password ?? ""), process.env.APP_PASSWORD!)) {
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set("wf_session", sessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("wf_session");
  return res;
}
