"use client";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { EdgeFilter } from "@/lib/types";
import { useEditor } from "./context";

export type FilterEdgeT = Edge<{ filter?: EdgeFilter | null }, "filter">;

/** Dotted connection with a filter button in the middle. */
export default function FilterEdge(props: EdgeProps<FilterEdgeT>) {
  const { editFilter, running } = useEditor();
  const [path, x, y] = getBezierPath(props);
  const filter = props.data?.filter;
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        className={`m-edge ${running ? "running" : ""} ${props.selected ? "sel" : ""}`}
        interactionWidth={24}
      />
      <EdgeLabelRenderer>
        <button
          className={`m-filter nodrag nopan ${filter ? "on" : ""}`}
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
          title={filter ? `Filter: ${filter.label || "condition"} (click to edit)` : "Set up a filter on this connection"}
          onClick={(e) => { e.stopPropagation(); editFilter(props.id); }}
        >
          {filter ? <>⏚ {filter.label || "Filter"}</> : "⏚"}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}
