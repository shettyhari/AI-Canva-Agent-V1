"use client";
import {
  addEdge, Background, BackgroundVariant, Controls, MiniMap, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Connection,
} from "@xyflow/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/components/api";
import Icon from "@/components/Icon";
import Switch from "@/components/Switch";
import { defaultParams, NODE_DEF_MAP } from "@/lib/nodes/catalog";
import type { CredentialSummary, EdgeFilter, Execution, Workflow, WorkflowGraph, WorkflowNode } from "@/lib/types";
import { EditorContext, type EditorActions } from "./context";
import FilterEdge, { type FilterEdgeT } from "./FilterEdge";
import FilterModal from "./FilterModal";
import FlowNode, { type FlowNodeT } from "./FlowNode";
import ModulePicker from "./ModulePicker";
import NodePanel from "./NodePanel";

const nodeTypes = { wf: FlowNode };
const edgeTypes = { filter: FilterEdge };
const uid = () => Math.random().toString(36).slice(2, 10);
const STEP_X = 230;
const STEP_Y = 170;

function toFlow(graph: WorkflowGraph): { nodes: FlowNodeT[]; edges: FilterEdgeT[] } {
  return {
    nodes: graph.nodes.map(({ id, position, ...wf }) => ({ id, type: "wf", position, data: { wf } })),
    edges: graph.edges.map((e) => ({
      id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? "main", type: "filter", data: { filter: e.filter ?? null },
    })),
  };
}

function toGraph(nodes: FlowNodeT[], edges: FilterEdgeT[]): WorkflowGraph {
  return {
    nodes: nodes.map((n) => ({ ...n.data.wf, id: n.id, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })),
    edges: edges.map((e) => ({
      id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? "main",
      ...(e.data?.filter ? { filter: e.data.filter } : {}),
    })),
  };
}

/** Comparable string of what gets saved (same key order and rounding either way). */
function snapshot(name: string, graph: WorkflowGraph) {
  const { nodes, edges } = toFlow(graph);
  return JSON.stringify({ name, graph: toGraph(nodes, edges) });
}

/** Left-to-right layout: each module one column after the module that feeds it. */
function autoLayout(nodes: FlowNodeT[], edges: FilterEdgeT[]): FlowNodeT[] {
  const depth = new Map<string, number>();
  const targets = new Set(edges.map((e) => e.target));
  const queue = nodes.filter((n) => !targets.has(n.id)).map((n) => n.id);
  queue.forEach((id) => depth.set(id, 0));
  for (let guard = 0; queue.length && guard < 10_000; guard++) {
    const id = queue.shift()!;
    for (const e of edges) if (e.source === id) {
      const d = depth.get(id)! + 1;
      if ((depth.get(e.target) ?? -1) < d && d < nodes.length) { depth.set(e.target, d); queue.push(e.target); }
    }
  }
  const columns = new Map<number, FlowNodeT[]>();
  for (const n of [...nodes].sort((a, b) => a.position.y - b.position.y)) {
    const d = depth.get(n.id) ?? 0;
    columns.set(d, [...(columns.get(d) ?? []), n]);
  }
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, col] of columns) col.forEach((n, i) => pos.set(n.id, { x: d * STEP_X, y: (i - (col.length - 1) / 2) * STEP_Y }));
  return nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }));
}

type Picker = { kind: "after"; nodeId: string; port: string } | { kind: "free" } | null;

function EditorInner({ workflow }: { workflow: Workflow }) {
  const initial = useMemo(() => toFlow(workflow.graph), [workflow]);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNodeT>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FilterEdgeT>(initial.edges);
  const [name, setName] = useState(workflow.name);
  const [active, setActive] = useState(workflow.active);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"params" | "output">("params");
  const [picker, setPicker] = useState<Picker>(null);
  const [filterEdge, setFilterEdge] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string; execId?: string } | null>(null);
  const [saved, setSaved] = useState(() => snapshot(workflow.name, workflow.graph));
  const rf = useReactFlow();

  useEffect(() => { api<CredentialSummary[]>("/api/credentials").then(setCredentials).catch(() => {}); }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "ok" ? 4000 : 12000);
    return () => clearTimeout(t);
  }, [toast]);

  const graph = useMemo(() => toGraph(nodes, edges), [nodes, edges]);
  const dirty = snapshot(name, graph) !== saved;

  const save = useCallback(async (nextActive = active) => {
    setSaving(true);
    try {
      const wf = await api<Workflow>(`/api/workflows/${workflow.id}`, { method: "PUT", json: { name, graph, active: nextActive } });
      setSaved(snapshot(wf.name, wf.graph));
      setActive(wf.active);
      setToast({ kind: "ok", text: nextActive !== active ? (wf.active ? "Workflow is ON: it now runs by itself." : "Workflow is OFF.") : "Saved." });
    } catch (e: any) {
      setToast({ kind: "error", text: e.message });
    } finally {
      setSaving(false);
    }
  }, [workflow.id, name, graph, active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function run() {
    setRunning(true);
    setNodes((ns) => ns.map((n) => ({ ...n, data: { ...n.data, run: undefined } })));
    try {
      const ex = await api<Execution>(`/api/workflows/${workflow.id}/run`, { method: "POST", json: { graph } });
      const byNode = new Map(ex.results.map((r) => [r.nodeId, r]));
      setNodes((ns) => ns.map((n) => ({ ...n, data: { ...n.data, run: byNode.get(n.id) } })));
      setToast(ex.status === "success"
        ? { kind: "ok", text: "Run finished. Click a bubble to see the data.", execId: ex.id }
        : { kind: "error", text: ex.error ?? "Run failed.", execId: ex.id });
    } catch (e: any) {
      setToast({ kind: "error", text: e.message });
    } finally {
      setRunning(false);
    }
  }

  const freeSpot = useCallback((p: { x: number; y: number }) => {
    const pos = { ...p };
    while (nodes.some((n) => Math.abs(n.position.x - pos.x) < 120 && Math.abs(n.position.y - pos.y) < 110)) pos.y += STEP_Y;
    return pos;
  }, [nodes]);

  const addModule = useCallback((type: string) => {
    const def = NODE_DEF_MAP[type];
    const names = new Set(nodes.map((n) => n.data.wf.name));
    let nm = def.label, i = 2;
    while (names.has(nm)) nm = `${def.label} ${i++}`;

    let pos: { x: number; y: number };
    const from = picker?.kind === "after" ? nodes.find((n) => n.id === picker.nodeId) : undefined;
    if (from && picker?.kind === "after") {
      const portIndex = NODE_DEF_MAP[from.data.wf.type]?.outputs.indexOf(picker.port) ?? 0;
      pos = freeSpot({ x: from.position.x + STEP_X, y: from.position.y + (portIndex > 0 ? STEP_Y * 0.6 : 0) });
    } else {
      const c = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      pos = freeSpot({ x: c.x - 40, y: c.y - 40 });
    }
    const node: FlowNodeT = { id: uid(), type: "wf", position: pos, data: { wf: { type, name: nm, params: defaultParams(def) } } };
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
    if (from && picker?.kind === "after" && !def.isTrigger) {
      setEdges((es) => [...es, { id: uid(), source: from.id, sourceHandle: picker.port, target: node.id, type: "filter", data: { filter: null } }]);
    }
    setPicker(null);
    setSelected(node.id);
    setTab("params");
  }, [nodes, picker, freeSpot, rf, setNodes, setEdges]);

  const onConnect = useCallback(
    (c: Connection) => setEdges((es) => addEdge({ ...c, id: uid(), type: "filter", data: { filter: null } }, es)),
    [setEdges],
  );

  const updateNode = useCallback((id: string, patch: Partial<Omit<WorkflowNode, "id" | "position">>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, wf: { ...n.data.wf, ...patch } } } : n)));
  }, [setNodes]);

  const deleteNode = useCallback((id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelected(null);
  }, [setNodes, setEdges]);

  const setEdgeFilter = (id: string, filter: EdgeFilter | null) =>
    setEdges((es) => es.map((e) => (e.id === id ? { ...e, data: { ...e.data, filter } } : e)));

  function align() {
    setNodes((ns) => autoLayout(ns, edges));
    setTimeout(() => rf.fitView({ padding: 0.3, maxZoom: 1, duration: 300 }), 50);
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ name, graph }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/[^\w-]+/g, "_")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const actions: EditorActions = useMemo(() => ({
    addAfter: (nodeId, port) => setPicker({ kind: "after", nodeId, port }),
    openNode: (nodeId, t = "params") => { setSelected(nodeId); setTab(t); },
    editFilter: (edgeId) => setFilterEdge(edgeId),
    running,
  }), [running]);

  const sel = nodes.find((n) => n.id === selected);
  const fEdge = edges.find((e) => e.id === filterEdge);
  const nodeName = (id?: string) => nodes.find((n) => n.id === id)?.data.wf.name ?? "";

  return (
    <EditorContext.Provider value={actions}>
      <div className="editor">
        <header className="m-head">
          <Link href="/" className="m-back" title="All workflows"><Icon name="back" size={18} /></Link>
          <Link href="/" className="m-crumb">Workflows</Link>
          <span className="m-crumb-sep">/</span>
          <input className="m-title" value={name} onChange={(e) => setName(e.target.value)} title="Rename workflow" />
          <span className={`badge ${active ? "active" : "off"}`}>{active ? "Active" : "Inactive"}</span>
          <div style={{ flex: 1 }} />
          <span className={`m-saved ${dirty ? "dirty" : ""}`}>{dirty ? "Unsaved changes" : "All changes saved"}</span>
          <label className="m-active" title="When active, Schedule and Webhook triggers run this workflow automatically">
            <Switch on={active} onChange={(v) => save(v)} /> Run automatically
          </label>
          <button onClick={() => save()} disabled={saving || !dirty} title="Save (Ctrl+S)">
            <Icon name="save" size={16} /> {saving ? "Saving…" : "Save"}
          </button>
          <button className="primary" onClick={run} disabled={running} title="Run once now with test data">
            <Icon name="play" size={14} /> {running ? "Running…" : "Run once"}
          </button>
        </header>

        <div className="canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => { setSelected(n.id); setTab("params"); }}
            onPaneClick={() => setSelected(null)}
            onNodesDelete={(del) => del.some((d) => d.id === selected) && setSelected(null)}
            isValidConnection={(c) => c.source !== c.target}
            deleteKeyCode={["Delete", "Backspace"]}
            connectionLineStyle={{ stroke: "#b9a7e0", strokeWidth: 4, strokeDasharray: "1 10", strokeLinecap: "round" }}
            fitView
            fitViewOptions={{ padding: 0.35, maxZoom: 1 }}
            minZoom={0.3}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="#d6cfe4" />
            <Controls position="bottom-right" showInteractive={false} />
            <MiniMap position="top-right" pannable zoomable nodeColor={(n) => NODE_DEF_MAP[(n as FlowNodeT).data.wf.type]?.color ?? "#999"} nodeBorderRadius={40} />
          </ReactFlow>

          {nodes.length === 0 && (
            <button className="m-start" onClick={() => setPicker({ kind: "free" })}>
              <span>+</span>
              <small>Add a trigger to start</small>
            </button>
          )}

          {sel && (
            <NodePanel
              id={sel.id}
              data={sel.data}
              credentials={credentials}
              tab={tab}
              onTab={setTab}
              onChange={(p) => updateNode(sel.id, p)}
              onDelete={() => deleteNode(sel.id)}
              onClose={() => setSelected(null)}
            />
          )}

          <div className="m-toolbar">
            <button className="m-tool primary-tool" onClick={() => setPicker({ kind: "free" })} title="Add a module">
              <Icon name="plus" size={16} /> Add step
            </button>
            <div className="m-sep" />
            <button className="m-tool" onClick={align} title="Tidy up the layout">
              <Icon name="layout" size={16} /> Tidy up
            </button>
            <button className="m-tool" onClick={exportJson} title="Download as JSON">
              <Icon name="download" size={16} /> Export
            </button>
            <Link className="m-tool" href={`/executions`} title="Run history">
              <Icon name="history" size={16} /> History
            </Link>
          </div>
        </div>

        {picker && <ModulePicker onPick={addModule} onClose={() => setPicker(null)} noTriggers={picker.kind === "after"} />}
        {fEdge && (
          <FilterModal
            filter={fEdge.data?.filter}
            fromName={nodeName(fEdge.source)}
            toName={nodeName(fEdge.target)}
            onSave={(f) => { setEdgeFilter(fEdge.id, f); setFilterEdge(null); }}
            onRemoveFilter={() => { setEdgeFilter(fEdge.id, null); setFilterEdge(null); }}
            onDeleteLink={() => { setEdges((es) => es.filter((e) => e.id !== fEdge.id)); setFilterEdge(null); }}
            onClose={() => setFilterEdge(null)}
          />
        )}
        {toast && (
          <div className={`alert ${toast.kind} toast`}>
            {toast.text}
            {toast.execId && <> <Link href={`/executions/${toast.execId}`}>Details</Link></>}
          </div>
        )}
      </div>
    </EditorContext.Provider>
  );
}

export default function Editor({ id }: { id: string }) {
  const [wf, setWf] = useState<Workflow | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Workflow>(`/api/workflows/${id}`).then(setWf).catch((e) => setError(e.message)); }, [id]);
  if (error) return <div className="page"><div className="alert error">{error}</div></div>;
  if (!wf) return <div className="page muted">Loading…</div>;
  return (
    <ReactFlowProvider>
      <EditorInner workflow={wf} />
    </ReactFlowProvider>
  );
}
