import type { NodeRunResult } from "@/lib/types";

export function Json({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}

/** Input, output, logs and error of one node in one run. */
export function RunDetails({ r }: { r: NodeRunResult }) {
  const ports = Object.entries(r.output ?? {});
  return (
    <div className="inner">
      {r.error && <div className="alert error">{r.error}</div>}
      {!!r.logs?.length && (
        <div><div className="section" style={{ marginTop: 0 }}>Logs</div><pre className="json">{r.logs.join("\n")}</pre></div>
      )}
      {r.input && (
        <div><div className="section" style={{ marginTop: 0 }}>Input · {r.input.length} item(s)</div><Json value={r.input} /></div>
      )}
      {ports.map(([port, items]) => (
        <div key={port}>
          <div className="section" style={{ marginTop: 0 }}>Output{ports.length > 1 ? ` "${port}"` : ""} · {items.length} item(s)</div>
          <Json value={items} />
        </div>
      ))}
    </div>
  );
}
