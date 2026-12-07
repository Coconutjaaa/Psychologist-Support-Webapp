// MEMO v3 bundled demo graph loader. Pure logic/types live in ./memoHelpers so unit tests can run without Vite.

import rawJson from "../../data/memo_session_6.json";
import rawCsv from "../../data/memo_session_6.csv?raw";
import { parseCsv, type MemoEdge, type MemoGraph, type MemoNode } from "./memoHelpers";

export * from "./memoHelpers";

/** The single demo graph bundled in src/data. Loaded once at module init. */
export const demoMemoGraph: MemoGraph = {
  meta: (rawJson as { meta?: Record<string, unknown> }).meta ?? {},
  nodes: (rawJson as { nodes: MemoNode[] }).nodes,
  edges: (rawJson as { edges: MemoEdge[] }).edges,
  transcript: parseCsv(rawCsv),
};
