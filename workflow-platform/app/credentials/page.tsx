"use client";
import { useCallback, useEffect, useState } from "react";
import ConnectGoogle from "@/components/ConnectGoogle";
import Icon from "@/components/Icon";
import ModuleIcon, { brandColor } from "@/components/ModuleIcon";
import { api, timeAgo } from "@/components/api";
import { CREDENTIAL_TYPES, type CredentialTypeDef } from "@/lib/nodes/catalog";
import type { CredentialSummary } from "@/lib/types";

const FORM_TYPES = CREDENTIAL_TYPES.filter((t) => !t.oauth);
const GOOGLE: CredentialTypeDef = CREDENTIAL_TYPES.find((t) => t.type === "google")!;
// Gallery order: Google first, the OAuth-app helper last.
const GALLERY = [GOOGLE, ...FORM_TYPES.filter((t) => t.type !== "googleApp"), FORM_TYPES.find((t) => t.type === "googleApp")!];
const typeOf = (type: string) => CREDENTIAL_TYPES.find((t) => t.type === type);
const title = (t: CredentialTypeDef) => (t.type === "google" ? "Google (Gmail, Sheets, Calendar, Drive)" : t.label);

/** Round logo for a connection type: the real logo, or a letter badge. */
function AppBadge({ t, size = 32 }: { t?: CredentialTypeDef; size?: number }) {
  return (
    <span className="app-badge" style={{ width: size, height: size, fontSize: size * 0.42, background: brandColor(t?.brand, t?.color ?? "#6d5bd0") }}>
      <ModuleIcon brand={t?.brand} icon={(t?.label ?? "?")[0]} size="56%" />
    </span>
  );
}

/** Dialog for adding one connection (a key form, or Google sign-in). */
function AddDialog({ t, onClose, onSaved, onPick }: { t: CredentialTypeDef; onClose: () => void; onSaved: (id: string) => void; onPick: (type: string) => void }) {
  const [name, setName] = useState("");
  const [data, setData] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      const c = await api<CredentialSummary>("/api/credentials", { method: "POST", json: { name: name.trim() || t.label, type: t.type, data } });
      onSaved(c.id);
    } catch (err: any) { setError(err.message); setSaving(false); }
  }

  return (
    <div className="m-overlay" onMouseDown={onClose}>
      <div className="dlg" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dlg-head">
          <AppBadge t={t} size={40} />
          <div style={{ flex: 1 }}>
            <div className="dlg-title">Connect {title(t)}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>Saved once, then usable in every workflow.</div>
          </div>
          <button className="ghost icon-btn" onClick={onClose} title="Close"><Icon name="x" /></button>
        </div>
        {t.type === "google" ? (
          <div className="dlg-body"><ConnectGoogle onSetupApp={() => onPick("googleApp")} /></div>
        ) : (
          <form onSubmit={save}>
            <div className="dlg-body">
              {(t.help || t.docsUrl) && (
                <div className="app-help">
                  <Icon name="sparkle" size={15} />
                  <div>
                    {t.help ?? "Paste the key from your account."}
                    {t.docsUrl && <> <a href={t.docsUrl} target="_blank" rel="noreferrer">Open the page where you get it <Icon name="external" size={12} /></a></>}
                  </div>
                </div>
              )}
              {t.fields.map((f, i) => (
                <label key={f.key} className="field"><span className="lbl">{f.label}</span>
                  <input
                    type={f.secret ? "password" : "text"}
                    autoComplete="off"
                    autoFocus={i === 0}
                    placeholder={f.placeholder ?? f.default}
                    value={data[f.key] ?? ""}
                    onChange={(e) => setData({ ...data, [f.key]: e.target.value })}
                  />
                </label>
              ))}
              <label className="field"><span className="lbl">Name <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Company ${t.label}`} />
                <div className="help">How it shows up when you pick it in a module.</div>
              </label>
              {error && <div className="alert error">{error}</div>}
            </div>
            <div className="dlg-foot">
              <span className="muted row" style={{ fontSize: 12, flex: 1 }}><Icon name="check" size={13} /> Encrypted, never shown again</span>
              <button type="button" onClick={onClose}>Cancel</button>
              <button className="primary" disabled={saving}>{saving ? "Saving…" : "Save connection"}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function CredentialsPage() {
  const [rows, setRows] = useState<CredentialSummary[] | null>(null);
  const [adding, setAdding] = useState<CredentialTypeDef | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [tests, setTests] = useState<Record<string, { ok?: boolean; message: string }>>({});

  async function test(id: string) {
    const c = rows?.find((r) => r.id === id);
    const sends = c?.type === "callmebot";
    if (sends && !confirm("This sends a test message to your WhatsApp. Continue?")) return;
    setTests((t) => ({ ...t, [id]: { message: "Testing…" } }));
    try {
      const r = await api<{ ok: boolean; message: string }>(`/api/credentials/${id}/test`, { method: "POST" });
      setTests((t) => ({ ...t, [id]: r }));
    } catch (e: any) { setTests((t) => ({ ...t, [id]: { ok: false, message: e.message } })); }
  }

  const load = useCallback(() => api<CredentialSummary[]>("/api/credentials").then(setRows), []);
  useEffect(() => {
    load();
    // Coming back from Google sign-in.
    const p = new URLSearchParams(window.location.search);
    if (p.get("gmail_connected")) setMsg({ kind: "ok", text: `Connected ${p.get("gmail_connected")}. You can now pick it in your Google modules.` });
    if (p.get("gmail_error")) { setMsg({ kind: "error", text: p.get("gmail_error")! }); setAdding(GOOGLE); }
    if (p.size) window.history.replaceState(null, "", "/credentials");
  }, [load]);

  async function remove(c: CredentialSummary) {
    if (!confirm(`Remove "${c.name}"? Modules that use it will stop working until you pick another connection.`)) return;
    await api(`/api/credentials/${c.id}`, { method: "DELETE" });
    load();
  }

  const match = (t: CredentialTypeDef) => title(t).toLowerCase().includes(q.trim().toLowerCase());

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Connections</h1>
          <div className="page-sub">Connect your apps once. Every workflow can then use them, without anyone seeing the keys.</div>
        </div>
      </div>
      {msg && <div className={`alert ${msg.kind}`} style={{ marginBottom: 16 }}>{msg.text}</div>}

      <div className="section-head" style={{ marginTop: 0 }}><h2>Connected</h2><span className="muted" style={{ fontSize: 13 }}>{rows?.length ? `${rows.length} connection${rows.length > 1 ? "s" : ""}` : ""}</span></div>
      <div className="card">
        {rows === null ? <div className="empty">Loading…</div> : rows.length === 0 ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="plug" size={22} /></div>
            <h3>Nothing connected yet</h3>
            Pick an app below to connect it.
          </div>
        ) : (
          <table className="list">
            <tbody>
              {rows.map((c) => {
                const t = typeOf(c.type);
                return (
                  <tr key={c.id}>
                    <td style={{ width: 52 }}><AppBadge t={t} /></td>
                    <td>
                      <div className="wf-name">{c.name}</div>
                      <div className="muted" style={{ fontSize: 12.5 }}>{t?.label ?? c.type}</div>
                      {tests[c.id] && (
                        <div className={`test-result ${tests[c.id].ok === true ? "ok" : tests[c.id].ok === false ? "bad" : ""}`}>
                          <Icon name={tests[c.id].ok === false ? "alert" : tests[c.id].ok ? "check" : "clock"} size={13} /> {tests[c.id].message}
                        </div>
                      )}
                    </td>
                    <td className="nw">
                      {tests[c.id]?.ok === false ? <span className="badge error">Not working</span> : <span className="badge active">Connected</span>}
                    </td>
                    <td className="nw" style={{ width: 90 }}>
                      <button className="small" onClick={() => test(c.id)} disabled={tests[c.id]?.message === "Testing…"}>Test</button>
                    </td>
                    <td className="muted nw" style={{ fontSize: 12.5 }}>Added {timeAgo(c.createdAt)}</td>
                    <td style={{ textAlign: "right", width: 50 }}>
                      <button className="ghost icon-btn danger" title="Remove connection" onClick={() => remove(c)}><Icon name="trash" size={16} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="section-head">
        <h2>Add a connection</h2>
        <div className="spacer" />
        <div className="search" style={{ width: 260 }}>
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search apps" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="app-grid">
        {GALLERY.filter(match).map((t) => (
          <button key={t.type} className="app-tile" onClick={() => setAdding(t)}>
            <AppBadge t={t} size={38} />
            <span className="app-tile-text">
              <span className="app-tile-name">{title(t)}</span>
              <span className="app-tile-sub">{t.type === "google" ? "Sign in with Google" : t.type === "googleApp" ? "Admin: enables Google sign-in" : "Paste a key"}</span>
            </span>
            <Icon name="plus" size={16} className="app-tile-plus" />
          </button>
        ))}
        {!GALLERY.some(match) && <p className="muted">No app matches “{q}”. Use the HTTP Request module for any other API.</p>}
      </div>

      {adding && (
        <AddDialog
          key={adding.type}
          t={adding}
          onClose={() => setAdding(null)}
          onPick={(type) => setAdding(typeOf(type) ?? null)}
          onSaved={(id) => {
            const sends = adding.type === "callmebot";
            setAdding(null);
            setMsg({ kind: "ok", text: sends ? "Connection saved. Click Test to get a test message on WhatsApp." : "Connection saved. Checking that it works…" });
            load().then(() => { if (!sends) test(id).then(() => setMsg(null)); });
          }}
        />
      )}
    </div>
  );
}
