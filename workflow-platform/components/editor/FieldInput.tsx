"use client";
import Link from "next/link";
import type { FieldDef } from "@/lib/nodes/catalog";
import type { CredentialSummary } from "@/lib/types";

export default function FieldInput({
  field, value, onChange, credentials,
}: { field: FieldDef; value: any; onChange: (v: any) => void; credentials: CredentialSummary[] }) {
  const v = value ?? field.default ?? "";
  let input: React.ReactNode;
  switch (field.type) {
    case "boolean":
      return (
        <label className="check">
          <input type="checkbox" checked={!!v} onChange={(e) => onChange(e.target.checked)} />
          {field.label}
        </label>
      );
    case "select":
      input = (
        <select value={v} onChange={(e) => onChange(e.target.value)}>
          {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
      break;
    case "credential": {
      const list = credentials.filter((c) => !field.credentialTypes || field.credentialTypes.includes(c.type));
      input = (
        <>
          <select value={v} onChange={(e) => onChange(e.target.value)}>
            <option value="">— none —</option>
            {list.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.type})</option>)}
          </select>
          {list.length === 0 && <div className="help">No matching credentials. <Link href="/credentials" target="_blank">Add one</Link></div>}
        </>
      );
      break;
    }
    case "text":
      input = <textarea rows={4} value={v} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "json":
      input = <textarea className="mono" rows={6} spellCheck={false} value={v} onChange={(e) => onChange(e.target.value)} />;
      break;
    case "code":
      input = <textarea className="mono" rows={14} spellCheck={false} value={v} onChange={(e) => onChange(e.target.value)} />;
      break;
    default:
      input = <input value={v} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <label className="field">
      <span className="lbl">{field.label}</span>
      {input}
      {field.help && <div className="help">{field.help}</div>}
    </label>
  );
}
