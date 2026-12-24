import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, decrypt, encrypt } from "./secret";
import type {
  CredentialSummary,
  Execution,
  ExecutionStatus,
  NodeRunResult,
  Workflow,
  WorkflowGraph,
} from "./types";
import { exampleWorkflow } from "./examples";

// One SQLite file for the whole app. Swap for Postgres when you need several servers.
const g = globalThis as unknown as { __wfdb?: DatabaseSync };

function db(): DatabaseSync {
  if (g.__wfdb) return g.__wfdb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const conn = new DatabaseSync(path.join(DATA_DIR, "app.db"));
  conn.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 0,
      graph TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS executions (
      id TEXT PRIMARY KEY,
      workflow_id TEXT NOT NULL,
      status TEXT NOT NULL,
      trigger TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      error TEXT,
      results TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_exec_wf ON executions(workflow_id, started_at);
    CREATE TABLE IF NOT EXISTS credentials (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS node_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_memory (
      session_key TEXT PRIMARY KEY,
      messages TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  g.__wfdb = conn;
  const count = conn.prepare("SELECT COUNT(*) AS n FROM workflows").get() as { n: number };
  if (count.n === 0) createWorkflow(exampleWorkflow.name, exampleWorkflow.graph);
  return conn;
}

export const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

// ---------- workflows ----------

function rowToWorkflow(r: any): Workflow {
  return {
    id: r.id,
    name: r.name,
    active: !!r.active,
    graph: JSON.parse(r.graph),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listWorkflows(): Workflow[] {
  return db().prepare("SELECT * FROM workflows ORDER BY updated_at DESC").all().map(rowToWorkflow);
}

export function getWorkflow(id: string): Workflow | null {
  const r = db().prepare("SELECT * FROM workflows WHERE id = ?").get(id);
  return r ? rowToWorkflow(r) : null;
}

export function createWorkflow(name: string, graph: WorkflowGraph): Workflow {
  const id = newId();
  const t = now();
  db()
    .prepare("INSERT INTO workflows (id, name, active, graph, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)")
    .run(id, name, JSON.stringify(graph), t, t);
  return getWorkflow(id)!;
}

export function updateWorkflow(
  id: string,
  patch: Partial<Pick<Workflow, "name" | "active" | "graph">>,
): Workflow | null {
  const cur = getWorkflow(id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  db()
    .prepare("UPDATE workflows SET name = ?, active = ?, graph = ?, updated_at = ? WHERE id = ?")
    .run(next.name, next.active ? 1 : 0, JSON.stringify(next.graph), now(), id);
  return getWorkflow(id);
}

export function deleteWorkflow(id: string) {
  db().prepare("DELETE FROM workflows WHERE id = ?").run(id);
  db().prepare("DELETE FROM executions WHERE workflow_id = ?").run(id);
}

// ---------- executions ----------

function rowToExecution(r: any, withResults = true): Execution {
  return {
    id: r.id,
    workflowId: r.workflow_id,
    workflowName: r.workflow_name ?? undefined,
    status: r.status,
    trigger: r.trigger,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    error: r.error,
    results: withResults ? JSON.parse(r.results) : [],
  };
}

export function createExecution(workflowId: string, trigger: string): Execution {
  const id = newId();
  db()
    .prepare("INSERT INTO executions (id, workflow_id, status, trigger, started_at) VALUES (?, ?, 'running', ?, ?)")
    .run(id, workflowId, trigger, now());
  return getExecution(id)!;
}

export function finishExecution(id: string, status: ExecutionStatus, results: NodeRunResult[], error?: string) {
  db()
    .prepare("UPDATE executions SET status = ?, results = ?, error = ?, finished_at = ? WHERE id = ?")
    .run(status, JSON.stringify(results), error ?? null, now(), id);
}

export function getExecution(id: string): Execution | null {
  const r = db()
    .prepare(
      "SELECT e.*, w.name AS workflow_name FROM executions e LEFT JOIN workflows w ON w.id = e.workflow_id WHERE e.id = ?",
    )
    .get(id);
  return r ? rowToExecution(r) : null;
}

export function listExecutions(workflowId?: string, limit = 100): Execution[] {
  const sql = `SELECT e.id, e.workflow_id, e.status, e.trigger, e.started_at, e.finished_at, e.error,
      w.name AS workflow_name FROM executions e LEFT JOIN workflows w ON w.id = e.workflow_id
      ${workflowId ? "WHERE e.workflow_id = ?" : ""} ORDER BY e.started_at DESC LIMIT ?`;
  const rows = workflowId ? db().prepare(sql).all(workflowId, limit) : db().prepare(sql).all(limit);
  return rows.map((r) => rowToExecution(r, false));
}

// ---------- credentials (encrypted at rest) ----------

export function listCredentials(): CredentialSummary[] {
  return db()
    .prepare("SELECT id, name, type, created_at FROM credentials ORDER BY name")
    .all()
    .map((r: any) => ({ id: r.id, name: r.name, type: r.type, createdAt: r.created_at }));
}

export function createCredential(name: string, type: string, data: Record<string, any>): CredentialSummary {
  const id = newId();
  db()
    .prepare("INSERT INTO credentials (id, name, type, data, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, name, type, encrypt(data), now());
  return { id, name, type, createdAt: now() };
}

export function getCredentialData(id: string): { type: string; data: Record<string, any> } | null {
  const r = db().prepare("SELECT type, data FROM credentials WHERE id = ?").get(id) as any;
  return r ? { type: r.type, data: decrypt(r.data) } : null;
}

export function deleteCredential(id: string) {
  db().prepare("DELETE FROM credentials WHERE id = ?").run(id);
}

// ---------- agent memory ----------

export type MemoryMessage = { role: "user" | "assistant"; content: string };

export function loadMemory(key: string): MemoryMessage[] {
  const r = db().prepare("SELECT messages FROM agent_memory WHERE session_key = ?").get(key) as any;
  return r ? JSON.parse(r.messages) : [];
}

export function saveMemory(key: string, messages: MemoryMessage[]) {
  db()
    .prepare(
      `INSERT INTO agent_memory (session_key, messages, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(session_key) DO UPDATE SET messages = excluded.messages, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(messages), now());
}

// ---------- node state (e.g. "last email already processed") ----------

export function getNodeState(key: string): any {
  const r = db().prepare("SELECT value FROM node_state WHERE key = ?").get(key) as any;
  return r ? JSON.parse(r.value) : undefined;
}

export function setNodeState(key: string, value: unknown) {
  db()
    .prepare(
      `INSERT INTO node_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(value), now());
}
