"use client";
import { useState } from "react";
import Icon from "@/components/Icon";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
    if (res.ok) window.location.href = "/";
    else { setError("That password is not right. Ask your admin (it is set as APP_PASSWORD in .env.local)."); setBusy(false); }
  }
  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <div className="login-brand">
          <span className="side-logo"><Icon name="zap" size={17} /></span>
          <span>Flowbase</span>
        </div>
        <h1>Sign in</h1>
        <p className="page-sub" style={{ margin: "4px 0 20px" }}>Enter your team password to manage workflows.</p>
        <label className="field">
          <span className="lbl">Team password</span>
          <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <div className="alert error" style={{ marginBottom: 12 }}>{error}</div>}
        <button className="primary" disabled={busy || !password} style={{ width: "100%", justifyContent: "center", padding: "9px 13px" }}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
