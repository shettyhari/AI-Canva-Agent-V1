"use client";
import { createContext, useContext } from "react";

/** Actions the canvas pieces (modules, connections) can trigger in the editor. */
export interface EditorActions {
  addAfter: (nodeId: string, port: string) => void;
  openNode: (nodeId: string, tab?: "params" | "output") => void;
  editFilter: (edgeId: string) => void;
  running: boolean;
}

export const EditorContext = createContext<EditorActions | null>(null);

export function useEditor(): EditorActions {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error("useEditor must be used inside the editor");
  return ctx;
}
