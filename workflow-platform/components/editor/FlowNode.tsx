"use client";
import { Handle, Position, useNodeConnections, type Node, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { NODE_DEF_MAP } from "@/lib/nodes/catalog";
import type { NodeRunResult, WorkflowNode } from "@/lib/types";
import ModuleIcon from "../ModuleIcon";
import { useEditor } from "./context";

export type FlowData = { wf: Omit<WorkflowNode, "id" | "position">; run?: NodeRunResult };
export type FlowNodeT = Node<FlowData, "wf">;

/** One port: its handle on the circle's edge, a label for multi-output modules, and a "+" bubble. */
function Port({ nodeId, port, top, showLabel }: { nodeId: string; port: string; top: string; showLabel: boolean }) {
  const { addAfter } = useEditor();
  const connected = useNodeConnections({ id: nodeId, handleType: "source", handleId: port }).length > 0;
  return (
    <>
      <Handle type="source" position={Position.Right} id={port} style={{ top }} />
      {showLabel && <span className="m-port" style={{ top }}>{port}</span>}
      <button
        className={`m-add nodrag ${connected ? "hover-only" : ""}`}
        style={{ top }}
        title="Add the next module"
        onClick={(e) => { e.stopPropagation(); addAfter(nodeId, port); }}
      >
        +
      </button>
    </>
  );
}

function FlowNode({ id, data, selected }: NodeProps<FlowNodeT>) {
  const { openNode } = useEditor();
  const def = NODE_DEF_MAP[data.wf.type];
  if (!def) return <div className="m-node"><div className="m-circle" style={{ background: "#999" }}>?</div></div>;
  const run = data.run;
  const count = run?.output ? Object.values(run.output).flat().length : 0;
  const multi = def.outputs.length > 1;
  return (
    <div className={`m-node ${selected ? "sel" : ""} ${run ? "st-" + run.status : ""} ${def.isTrigger ? "trigger" : ""}`}>
      {!def.isTrigger && <Handle type="target" position={Position.Left} />}
      <div className="m-circle" style={{ background: def.color }}>
        <span className="m-icon"><ModuleIcon brand={def.brand} icon={def.icon} /></span>
        {def.isTrigger && <span className="m-trigger-mark" title="Trigger: the workflow starts here">⚡</span>}
      </div>
      {run && run.status !== "skipped" && (
        <button
          className={`m-bubble nodrag ${run.status}`}
          title={run.status === "error" ? run.error : `${count} item(s) out. Click to inspect.`}
          onClick={(e) => { e.stopPropagation(); openNode(id, "output"); }}
        >
          {run.status === "error" ? "!" : count}
        </button>
      )}
      <div className="m-label">
        <div className="m-name">{data.wf.name}</div>
        <div className="m-type">{def.label}</div>
      </div>
      {def.outputs.map((o, i) => (
        <Port key={o} nodeId={id} port={o} showLabel={multi} top={multi ? `${28 + i * 44}%` : "50%"} />
      ))}
    </div>
  );
}

export default memo(FlowNode);
