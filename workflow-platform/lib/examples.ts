import type { WorkflowGraph } from "./types";

// Seeded on first start so there is something to click Run on. Needs no API keys.
export const exampleWorkflow: { name: string; graph: WorkflowGraph } = {
  name: "Example: route an order",
  graph: {
    nodes: [
      {
        id: "n1",
        type: "trigger.manual",
        name: "Start",
        position: { x: 0, y: 100 },
        params: { testData: '{\n  "customer": "Sara",\n  "total": 250,\n  "items": ["laptop stand", "usb hub"]\n}' },
      },
      {
        id: "n2",
        type: "core.set",
        name: "Add fields",
        position: { x: 260, y: 100 },
        params: {
          mode: "merge",
          fields: '{\n  "greeting": "Thanks {{ $json.customer }}!",\n  "itemCount": {{ $json.items.length }}\n}',
        },
      },
      {
        id: "n3",
        type: "core.if",
        name: "Big order?",
        position: { x: 520, y: 100 },
        params: { left: "{{ $json.total }}", operator: "gt", right: "100" },
      },
      {
        id: "n4",
        type: "core.code",
        name: "Flag for review",
        position: { x: 800, y: 20 },
        params: { mode: "all", code: "return items.map(i => ({ ...i, priority: 'high' }));" },
      },
      {
        id: "n5",
        type: "core.set",
        name: "Normal",
        position: { x: 800, y: 200 },
        params: { mode: "merge", fields: '{ "priority": "normal" }' },
      },
    ],
    edges: [
      { id: "e1", source: "n1", sourceHandle: "main", target: "n2" },
      { id: "e2", source: "n2", sourceHandle: "main", target: "n3" },
      { id: "e3", source: "n3", sourceHandle: "true", target: "n4" },
      { id: "e4", source: "n3", sourceHandle: "false", target: "n5" },
    ],
  },
};
