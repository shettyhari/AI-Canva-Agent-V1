// Shared types used by both the browser (editor) and the server (engine).

export type Item = Record<string, any>;

export interface WorkflowNode {
  id: string;
  type: string; // node type id from the catalog, e.g. "core.http"
  name: string; // unique, human readable, used in expressions: $node("Name")
  position: { x: number; y: number };
  params: Record<string, any>;
  settings?: NodeSettings;
}

export interface NodeSettings {
  retries?: number; // extra attempts after a failure
  retryDelayMs?: number;
  continueOnFail?: boolean; // emit {error} item instead of failing the run
}

export interface WorkflowEdge {
  id: string;
  source: string;
  sourceHandle?: string | null; // output port name, default "main"
  target: string;
  filter?: EdgeFilter | null; // only items that pass go through this connection
}

export interface EdgeFilter {
  label?: string;
  left: string; // usually an expression, e.g. {{ $json.total }}
  operator: string;
  right?: string;
}

export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface Workflow {
  id: string;
  name: string;
  active: boolean;
  graph: WorkflowGraph;
  createdAt: string;
  updatedAt: string;
}

export type NodeRunStatus = "success" | "error" | "skipped";

export interface NodeRunResult {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  status: NodeRunStatus;
  startedAt?: string;
  durationMs?: number;
  input?: Item[];
  output?: Record<string, Item[]>; // port -> items
  error?: string;
  logs?: string[];
}

export type ExecutionStatus = "running" | "success" | "error";

export interface Execution {
  id: string;
  workflowId: string;
  workflowName?: string;
  status: ExecutionStatus;
  trigger: string; // manual | webhook | schedule
  startedAt: string;
  finishedAt?: string | null;
  error?: string | null;
  results: NodeRunResult[];
}

export interface CredentialSummary {
  id: string;
  name: string;
  type: string;
  createdAt: string;
}
