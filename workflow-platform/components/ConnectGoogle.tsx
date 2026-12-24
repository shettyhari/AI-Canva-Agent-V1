"use client";
import { useEffect, useState } from "react";
import { GOOGLE_SERVICES } from "@/lib/googleServices";
import { api } from "./api";
import Icon from "./Icon";
import ModuleIcon, { brandColor } from "./ModuleIcon";

interface Status { configured: boolean; source: "env" | "connection" | null; redirectUri: string }

const APIS = [
  ["Gmail API", "gmail.googleapis.com"],
  ["Google Sheets API", "sheets.googleapis.com"],
  ["Google Calendar API", "calendar-json.googleapis.com"],
  ["Google Drive API", "drive.googleapis.com"],
];

/** Content of the "Google" dialog: pick services, sign in, and the one-time setup steps. */
export default function ConnectGoogle({ onSetupApp }: { onSetupApp: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [picked, setPicked] = useState<string[]>(["gmail_read"]);

  useEffect(() => {
    api<Status>("/api/oauth/google/status").then((s) => { setStatus(s); setShowSetup(!s.configured); });
  }, []);

  const toggle = (k: string) => setPicked(picked.includes(k) ? picked.filter((p) => p !== k) : [...picked, k]);
  const ready = !!status?.configured && picked.length > 0;

  return (
    <div>
      <div className="dlg-step"><span>1</span> Choose what workflows may use</div>
      <div className="svc-row">
        {Object.entries(GOOGLE_SERVICES).map(([k, s]) => (
          <label key={k} className={`svc ${picked.includes(k) ? "on" : ""}`}>
            <input type="checkbox" checked={picked.includes(k)} onChange={() => toggle(k)} />
            <span className="svc-logo" style={{ background: brandColor(s.brand, "#4285F4") }}><ModuleIcon brand={s.brand} size="64%" /></span>
            {s.label}
          </label>
        ))}
      </div>

      <div className="dlg-step" style={{ marginTop: 20 }}><span>2</span> Sign in</div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <a
          className={`btn ${ready ? "" : "disabled"}`}
          href={ready ? `/api/oauth/google/start?services=${picked.join(",")}` : undefined}
          onClick={(e) => { if (!ready) { e.preventDefault(); if (!status?.configured) setShowSetup(true); } }}
        >
          <GoogleG /> Sign in with Google
        </a>
        {status && !status.configured && <span className="muted" style={{ fontSize: 12.5 }}>Finish the one-time setup below first.</span>}
        {status?.configured && <span className="row" style={{ fontSize: 12.5, color: "var(--ok)" }}><Icon name="check" size={14} /> Google sign-in is set up</span>}
      </div>

      {status && (
        <div className="setup-box">
          <button className="ghost small" onClick={() => setShowSetup(!showSetup)}>
            <Icon name="chevron" size={14} className={showSetup ? "rot90" : ""} />
            One-time setup {status.configured ? "(done)" : "(about 5 minutes, done once by an admin)"}
          </button>
          {showSetup && (
            <ol className="setup">
              <li>Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud Console</a> and create a project (any name, e.g. “Flowbase”).</li>
              <li>
                Enable the APIs you will use:{" "}
                {APIS.map(([name, id], i) => (
                  <span key={id}>{i > 0 && ", "}<a href={`https://console.cloud.google.com/apis/library/${id}`} target="_blank" rel="noreferrer">{name}</a></span>
                ))}.
              </li>
              <li>
                Go to <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a> and set up the consent screen.
                <ul>
                  <li><b>Google Workspace (company) account:</b> choose <b>Internal</b>.</li>
                  <li><b>Personal @gmail.com:</b> choose <b>External</b>, add your address under <b>Audience → Test users</b>, then click <b>Publish app</b> (otherwise Google disconnects you every 7 days).</li>
                </ul>
              </li>
              <li>
                Under <b>Clients</b>, create an OAuth client of type <b>Web application</b> with this <b>Authorized redirect URI</b>:
                <div className="copy-row" style={{ marginTop: 6 }}>
                  <input readOnly value={status.redirectUri} onFocus={(e) => e.target.select()} />
                  <button className="small" onClick={() => navigator.clipboard?.writeText(status.redirectUri)}>Copy</button>
                </div>
              </li>
              <li>
                Copy the <b>Client ID</b> and <b>Client secret</b> into the{" "}
                <a href="#" onClick={(e) => { e.preventDefault(); onSetupApp(); }}>Google OAuth app</a> connection.
              </li>
              <li>Come back here and click <b>Sign in with Google</b>. If Google says “Google hasn’t verified this app”, that’s your own app: click <b>Advanced → Go to … (unsafe)</b>.</li>
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

/** Google's multicolour "G" for the sign-in button. */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
      <path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
