// Pure MEMO v3 types, labels, CSV parser, legacy KG converter, transcript/summary adapters,
// and Analysis helpers. Kept free of Vite-specific asset imports so unit tests can run in Node.

import type { KgEdge, KgNode, NodeType, SessionSummary, TranscriptLine } from "../../types";

export type MemoNodeClass =
  | "Session" | "Stage" | "Concern" | "Reaction" | "Situation"
  | "Coping" | "ClientFact" | "Intervention" | "Plan" | "RiskItem";

export type MemoEdgeType =
  | "HAS_STAGE" | "DISCUSSES" | "MANIFESTS_AS" | "CONTEXT_OF"
  | "MITIGATES" | "ADDRESSES" | "TRIGGERS" | "LEADS_TO"
  | "ABOUT" | "TARGETS" | "ELICITS";

export type MemoNode = {
  id: string;
  class: MemoNodeClass;
  props: Record<string, unknown>;
  evidenceTurns: number[];
};

export type MemoEdge = {
  type: MemoEdgeType;
  source: string;
  target: string;
  props?: Record<string, unknown>;
};

export type TranscriptTurn = { speaker: "clinician" | "patient"; text: string };

export type MemoGraph = {
  meta: Record<string, unknown>;
  nodes: MemoNode[];
  edges: MemoEdge[];
  /** Transcript keyed by turn index (parsed from the attached session CSV). */
  transcript: Record<number, TranscriptTurn>;
};

const MEMO_NODE_CLASSES: MemoNodeClass[] = ["Session", "Stage", "Concern", "Reaction", "Situation", "Coping", "ClientFact", "Intervention", "Plan", "RiskItem"];
const MEMO_EDGE_TYPES: MemoEdgeType[] = ["HAS_STAGE", "DISCUSSES", "MANIFESTS_AS", "CONTEXT_OF", "MITIGATES", "ADDRESSES", "TRIGGERS", "LEADS_TO", "ABOUT", "TARGETS", "ELICITS"];

/** Parse the supported one-session MEMO pipeline JSON without deriving or rewriting its graph. */
export function parseMemoGraphJson(json: string): MemoGraph {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The JSON root must be an object.");
  const root = parsed as Record<string, unknown>;
  const meta = root.meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta) || (meta as Record<string, unknown>).schema_version !== "memo_hill_v1") {
    throw new Error("Expected a MEMO memo_hill_v1 result file.");
  }
  if (!Array.isArray(root.nodes) || root.nodes.length === 0) throw new Error("The result file must contain graph nodes.");
  if (!Array.isArray(root.edges)) throw new Error("The result file must contain an edges array.");

  const ids = new Set<string>();
  const nodes = root.nodes.map((value, index): MemoNode => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Node ${index + 1} is invalid.`);
    const node = value as Record<string, unknown>;
    if (typeof node.id !== "string" || !node.id.trim() || ids.has(node.id)) throw new Error(`Node ${index + 1} has a missing or duplicate id.`);
    if (typeof node.class !== "string" || !MEMO_NODE_CLASSES.includes(node.class as MemoNodeClass)) throw new Error(`Node ${node.id} has an unsupported class.`);
    if (!node.props || typeof node.props !== "object" || Array.isArray(node.props)) throw new Error(`Node ${node.id} has invalid props.`);
    if (!Array.isArray(node.evidenceTurns) || !node.evidenceTurns.every((turn) => Number.isInteger(turn) && turn >= 0)) throw new Error(`Node ${node.id} has invalid evidenceTurns.`);
    ids.add(node.id);
    return { id: node.id, class: node.class as MemoNodeClass, props: { ...(node.props as Record<string, unknown>) }, evidenceTurns: [...node.evidenceTurns] as number[] };
  });
  const sessions = nodes.filter((node) => node.class === "Session");
  if (sessions.length !== 1) throw new Error("Import exactly one session per new case.");
  if (!nodes.some((node) => node.class === "Concern")) throw new Error("The result file must contain at least one Concern node.");

  const edges = root.edges.map((value, index): MemoEdge => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Edge ${index + 1} is invalid.`);
    const edge = value as Record<string, unknown>;
    if (typeof edge.type !== "string" || !MEMO_EDGE_TYPES.includes(edge.type as MemoEdgeType)) throw new Error(`Edge ${index + 1} has an unsupported relationship type.`);
    if (typeof edge.source !== "string" || typeof edge.target !== "string" || !ids.has(edge.source) || !ids.has(edge.target)) throw new Error(`Edge ${index + 1} refers to a missing node.`);
    const props = edge.props && typeof edge.props === "object" && !Array.isArray(edge.props) ? { ...(edge.props as Record<string, unknown>) } : undefined;
    return { type: edge.type as MemoEdgeType, source: edge.source, target: edge.target, ...(props ? { props } : {}) };
  });
  return { meta: { ...(meta as Record<string, unknown>) }, nodes, edges, transcript: {} };
}

// --- English labels --------------------------------------------------------

export const classLabel: Record<MemoNodeClass, string> = {
  Session: "Session", Stage: "Stage", Concern: "Concern", Reaction: "Reaction",
  Situation: "Situation", Coping: "Coping", ClientFact: "Client fact",
  Intervention: "Intervention", Plan: "Plan", RiskItem: "Risk",
};

export const edgeLabel: Record<MemoEdgeType, string> = {
  HAS_STAGE: "has stage", DISCUSSES: "discusses", MANIFESTS_AS: "shows up as",
  CONTEXT_OF: "context of", MITIGATES: "mitigates", ADDRESSES: "addresses",
  TRIGGERS: "triggers", LEADS_TO: "leads to", ABOUT: "about",
  TARGETS: "targets", ELICITS: "elicits",
};

export const rankLabel: Record<string, string> = { primary: "primary", secondary: "secondary", other: "other" };
export const channelLabel: Record<string, string> = { physiological: "physiological", emotional: "emotional", behavioral: "behavioral" };
export const temporalityLabel: Record<string, string> = { past: "past", present: "present", anticipated: "anticipated" };
export const planKindLabel: Record<string, string> = { goal: "goal", homework: "homework", referral: "referral", "follow-up": "follow-up" };
export const skillLabel: Record<string, string> = {
  reflection: "reflection", challenge: "challenge", interpretation: "interpretation",
  immediacy: "immediacy", "self-disclosure": "self-disclosure", information: "information",
  "direct guidance": "direct guidance", unspecified: "unspecified",
};
export const riskTypeLabel: Record<string, string> = {
  suicide: "suicide", "self-harm": "self-harm", "harm-to-others": "harm to others", substance: "substance",
};
export const riskStatusLabel: Record<string, string> = { endorsed: "endorsed", denied: "denied" };
export const domainLabel: Record<string, string> = {
  mood: "mood", "anxiety/stress": "anxiety/stress", relationships: "relationships",
  family: "family", "work/school": "work/school", "grief/loss": "grief/loss",
  trauma: "trauma", "substance use": "substance use", "physical health": "physical health",
  "self-esteem/identity": "self-esteem/identity", other: "other",
};

const edgeTypeByLabel = new Map<string, MemoEdgeType>(
  (Object.entries(edgeLabel) as [MemoEdgeType, string][]).map(([type, label]) => [label.toLowerCase(), type]),
);

// --- Helpers --------------------------------------------------------------

/** Short property chip (just the most important prop — e.g. Concern.rank → "primary"). */
export function nodeChip(node: MemoNode): string | undefined {
  const p = node.props as Record<string, string | string[] | undefined>;
  switch (node.class) {
    case "Concern": return typeof p.rank === "string" ? rankLabel[p.rank] : undefined;
    case "Reaction": return typeof p.channel === "string" ? channelLabel[p.channel] : undefined;
    case "Situation": return typeof p.temporality === "string" ? temporalityLabel[p.temporality] : undefined;
    case "Plan": return typeof p.kind === "string" ? planKindLabel[p.kind] : undefined;
    case "Intervention": return typeof p.skill === "string" ? skillLabel[p.skill] : undefined;
    case "RiskItem": {
      const type = typeof p.type === "string" ? riskTypeLabel[p.type] ?? p.type : "risk";
      const status = typeof p.status === "string" ? riskStatusLabel[p.status] ?? p.status : "N/A";
      return `${type} · ${status}`;
    }
    default: return undefined;
  }
}

export function nodeText(node: MemoNode): string {
  const p = node.props as Record<string, unknown>;
  if (typeof p.text === "string") return p.text;
  if (typeof p.summary === "string") return p.summary;
  if (node.class === "RiskItem") return nodeChip(node) ?? node.id;
  return node.id;
}

export function shortLabel(node: MemoNode): string {
  const text = nodeText(node).replace(/^The (client|patient|therapist) /i, "");
  const firstSentence = text.split(/[.!?]/)[0] ?? text;
  return firstSentence.length > 60 ? firstSentence.slice(0, 57) + "…" : firstSentence;
}

export function byFirstTurn(a: MemoNode, b: MemoNode) {
  const fa = Math.min(Infinity, ...(a.evidenceTurns ?? []).filter(Number.isFinite));
  const fb = Math.min(Infinity, ...(b.evidenceTurns ?? []).filter(Number.isFinite));
  if (fa !== fb) return fa - fb;
  return a.id.localeCompare(b.id, undefined, { numeric: true });
}

// --- Converter: MEMO → legacy KgNode/KgEdge ------------------------------

const classToColumn: Record<MemoNodeClass, number> = {
  Session: -1, Stage: -1,
  Situation: 0, Concern: 1, ClientFact: 1,
  Reaction: 2, Coping: 2,
  Intervention: 3, Plan: 3, RiskItem: 3,
};

function classToNodeType(n: MemoNode): NodeType {
  switch (n.class) {
    case "Situation": return "เหตุการณ์";
    case "Concern":
    case "ClientFact": return "ความคิด";
    case "Reaction": {
      const channel = (n.props as { channel?: string }).channel;
      if (channel === "emotional") return "อารมณ์";
      if (channel === "behavioral") return "พฤติกรรม";
      return "อาการ";
    }
    case "Coping":
    case "Intervention":
    case "Plan": return "ปัจจัยปกป้อง";
    case "RiskItem": return "อาการ";
    default: return "ความคิด";
  }
}

function categoryFor(n: MemoNode): string {
  const chip = nodeChip(n);
  return chip ? `${classLabel[n.class]} · ${chip}` : classLabel[n.class];
}

/** Legacy edge relation label (English). Returns null for structural edges that should be hidden. */
function edgeRelation(type: MemoEdgeType): string | null {
  if (type === "HAS_STAGE" || type === "DISCUSSES") return null;
  return edgeLabel[type];
}

const STOPWORDS = new Set([
  "the", "and", "that", "with", "for", "are", "was", "were", "her", "she", "his", "him",
  "they", "their", "them", "this", "from", "have", "has", "had", "not", "but", "when",
  "what", "who", "how", "been", "about", "into", "during", "client", "patient", "therapist",
  "states", "notes", "reports", "noting", "admits", "confirms", "expresses", "after",
  "before", "also", "other", "more", "most", "very", "just", "some", "like", "then",
  "than", "because", "while", "only", "really", "actually", "would", "could", "should",
  "there", "here", "does", "did", "can", "will", "being", "getting",
]);

function extractWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0E00-\u0E7F/+-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function keywordsForNode(n: MemoNode, quoteText: string): string[] {
  const p = n.props as Record<string, unknown>;
  const extras: string[] = [classLabel[n.class].toLowerCase()];
  if (n.class === "Concern") {
    extras.push("concern", "ปัญหา", "ประเด็น", "ความกังวล");
    if (p.rank === "primary") extras.push("primary", "ประเด็นหลัก", "อาการหลัก");
    if (p.rank === "secondary") extras.push("secondary");
    if (Array.isArray(p.domain)) {
      for (const d of p.domain) {
        if (typeof d !== "string") continue;
        extras.push(d, ...d.split("/"));
        if (d === "anxiety/stress") extras.push("anxiety", "stress", "กังวล", "เครียด");
        if (d === "mood") extras.push("sadness", "เศร้า", "อารมณ์");
        if (d === "work/school") extras.push("งาน", "ที่ทำงาน");
      }
    }
  } else if (n.class === "Reaction") {
    extras.push("reaction", "symptom", "อาการ");
    if (typeof p.channel === "string") extras.push(p.channel);
    if (p.channel === "physiological") extras.push("ร่างกาย", "อาการทางกาย");
    if (p.channel === "emotional") extras.push("อารมณ์", "ความรู้สึก");
    if (p.channel === "behavioral") extras.push("พฤติกรรม");
  } else if (n.class === "Situation") {
    extras.push("situation", "trigger", "context", "เหตุการณ์", "ตัวกระตุ้น", "สถานการณ์");
    if (typeof p.temporality === "string") extras.push(p.temporality);
  } else if (n.class === "Coping") {
    extras.push("coping", "ปัจจัยปกป้อง", "รับมือ", "ช่วย");
  } else if (n.class === "ClientFact") {
    extras.push("fact", "history", "ประวัติ", "ข้อมูล");
  } else if (n.class === "Intervention") {
    extras.push("intervention", "clinician", "ทักษะ", "ช่วย");
    if (typeof p.skill === "string") extras.push(p.skill);
    if (typeof p.technique === "string") extras.push(p.technique);
  } else if (n.class === "Plan") {
    extras.push("plan", "agreed", "ปัจจัยปกป้อง", "แผน", "เป้าหมาย", "การบ้าน");
    if (typeof p.kind === "string") extras.push(p.kind);
  } else if (n.class === "RiskItem") {
    extras.push("risk", "ความเสี่ยง");
    if (typeof p.type === "string") extras.push(p.type);
    if (typeof p.status === "string") extras.push(p.status);
  }
  return [...new Set([...extras, ...extractWords(nodeText(n)), ...extractWords(quoteText)])];
}

/** Convert a MEMO graph into the shapes the existing 4-column KG viewer expects. */
export function memoToLegacy(graph: MemoGraph, sessionNumber: number): { nodes: KgNode[]; edges: KgEdge[] } {
  const perColumn = new Map<number, number>();
  const nodes: KgNode[] = [];
  const idSet = new Set<string>();
  for (const n of graph.nodes) {
    const col = classToColumn[n.class];
    if (col < 0) continue;
    const row = perColumn.get(col) ?? 0;
    perColumn.set(col, row + 1);
    const firstTurn = [...(n.evidenceTurns ?? [])].sort((a, b) => a - b)[0];
    const entry = typeof firstTurn === "number" ? graph.transcript[firstTurn] : undefined;
    const quote = entry?.text ? `“${entry.text}”` : nodeText(n);
    nodes.push({
      id: n.id, col, row,
      label: shortLabel(n),
      type: classToNodeType(n),
      since: sessionNumber,
      category: categoryFor(n),
      quote,
      session: sessionNumber,
      time: typeof firstTurn === "number" ? `Turn ${firstTurn}` : "N/A",
      keywords: keywordsForNode(n, entry?.text ?? ""),
    });
    idSet.add(n.id);
  }
  const edges: KgEdge[] = [];
  for (const e of graph.edges) {
    const rel = edgeRelation(e.type);
    if (!rel) continue;
    if (!idSet.has(e.source) || !idSet.has(e.target)) continue;
    edges.push([e.source, e.target, rel]);
  }
  return { nodes, edges };
}

// --- CSV parser & transcript/summary adapters ----------------------------

const SPEAKER_MAP: Record<string, "clinician" | "patient"> = { T: "clinician", P: "patient" };

export function parseCsv(text: string): Record<number, TranscriptTurn> {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const t = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"') {
      if (quoted && t[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ",") { row.push(value); value = ""; }
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += c;
  }
  row.push(value); rows.push(row);
  const header = rows.shift() ?? [];
  const idCol = header.indexOf("ID");
  const typeCol = header.indexOf("Type");
  const textCol = header.indexOf("Utterance");
  const turns: Record<number, TranscriptTurn> = {};
  if (idCol < 0 || typeCol < 0 || textCol < 0) return turns;
  for (const r of rows) {
    const idMatch = /^(\d+)_(\d+)$/.exec((r[idCol] || "").trim());
    if (!idMatch) continue;
    const speaker = SPEAKER_MAP[r[typeCol]?.trim() ?? ""];
    if (!speaker) continue;
    turns[Number(idMatch[2])] = { speaker, text: (r[textCol] ?? "").trim() };
  }
  return turns;
}

/** Convert a MEMO graph's turn-keyed transcript into sorted `TranscriptLine[]` for TranscriptModal & NodeEditModal. */
export function memoTranscriptLines(graph: MemoGraph): TranscriptLine[] {
  return Object.entries(graph.transcript)
    .map(([turn, entry]) => ({ turn: Number(turn), entry }))
    .filter(({ turn }) => Number.isFinite(turn))
    .sort((a, b) => a.turn - b.turn)
    .map(({ turn, entry }) => ({
      time: `Turn ${turn}`,
      speaker: entry.speaker,
      text: entry.text,
    }));
}

/** Build a `SessionSummary` from a MEMO graph so OverviewTab / SessionRecap displays full session details. */
export function memoSessionSummary(graph: MemoGraph, sessionNumber: number): SessionSummary | null {
  const sessionNode = graph.nodes.find((n) => n.class === "Session");
  const sessionSummary = typeof sessionNode?.props.summary === "string" ? sessionNode.props.summary : "";
  const refSummary = typeof graph.meta.reference_summary === "string" ? graph.meta.reference_summary : "";
  const gist = sessionSummary || refSummary;
  const contentNodes = graph.nodes.filter((n) => n.class !== "Session" && n.class !== "Stage").sort(byFirstTurn);
  if (!gist && !contentNodes.length) return null;

  const keyClasses = new Set<MemoNodeClass>(["Concern", "Reaction", "Situation", "Coping", "RiskItem"]);
  const keyNodes = contentNodes.filter((n) => keyClasses.has(n.class));
  const fallbackFacts = keyNodes.length ? keyNodes : contentNodes.filter((n) => n.class === "ClientFact");
  const keyPoints = fallbackFacts.map((n) => {
    const chip = nodeChip(n);
    return chip ? `${classLabel[n.class]} (${chip}): ${nodeText(n)}` : `${classLabel[n.class]}: ${nodeText(n)}`;
  });

  const interventions = contentNodes
    .filter((n) => n.class === "Intervention")
    .map((n) => {
      const skill = typeof n.props.skill === "string" ? skillLabel[n.props.skill] ?? n.props.skill : undefined;
      return skill && skill !== "unspecified" ? `${skill}: ${nodeText(n)}` : nodeText(n);
    });

  const plans = contentNodes.filter((n) => n.class === "Plan");
  const homework = plans.map((n) => {
    const kind = typeof n.props.kind === "string" ? planKindLabel[n.props.kind] ?? n.props.kind : undefined;
    return kind ? `${kind}: ${nodeText(n)}` : nodeText(n);
  });

  return {
    session: sessionNumber,
    gist,
    keyPoints,
    interventions,
    homework,
    nextFocus: plans.length ? plans.map(nodeText).join(" · ") : undefined,
  };
}

// --- Analysis helpers -----------------------------------------------------

function linkedNodes(graph: MemoGraph, from: string, type: MemoEdge["type"], outgoing: boolean, cls: MemoNode["class"]) {
  const ids = new Set<string>();
  for (const e of graph.edges) {
    if (e.type !== type) continue;
    const a = outgoing ? e.source : e.target;
    const b = outgoing ? e.target : e.source;
    if (a !== from) continue;
    const other = graph.nodes.find((n) => n.id === b);
    if (other?.class === cls) ids.add(b);
  }
  return [...ids].map((id) => graph.nodes.find((n) => n.id === id)!).sort(byFirstTurn);
}

export type ConcernCoverageResult = {
  concerns: MemoNode[];
  focus: MemoNode | undefined;
  situations: MemoNode[];
  reactions: MemoNode[];
  plans: MemoNode[];
  copings: MemoNode[];
  interventions: MemoNode[];
  clientFacts: MemoNode[];
  /** Edge-based provenance label for each linked node id (why it appears under this concern). */
  reasons: Record<string, string>;
  cells: { label: string; count: number; empty: string; rule: string }[];
  missing: { label: string; count: number; empty: string; rule: string }[];
};

/** Counts concern links that can be rendered in the Analysis graph (Session and Stage are hidden there). */
export function concernVisibleEdgeCount(graph: MemoGraph, nodeId: string) {
  const visibleNodeIds = new Set(graph.nodes
    .filter((node) => node.class !== "Session" && node.class !== "Stage")
    .map((node) => node.id));
  return graph.edges.filter((edge) =>
    (edge.source === nodeId && visibleNodeIds.has(edge.target)) ||
    (edge.target === nodeId && visibleNodeIds.has(edge.source)),
  ).length;
}

export function analyzeConcernCoverage(graph: MemoGraph, focusId?: string): ConcernCoverageResult {
  const concerns = graph.nodes.filter((n) => n.class === "Concern");
  const primary = concerns.find((n) => (n.props as { rank?: string }).rank === "primary") ?? concerns[0];
  const focus = concerns.find((n) => n.id === focusId) ?? primary;
  if (!focus) {
    return { concerns, focus: undefined, situations: [], reactions: [], plans: [], copings: [], interventions: [], clientFacts: [], reasons: {}, cells: [], missing: [] };
  }

  const reasons: Record<string, string> = {};
  const reactions = linkedNodes(graph, focus.id, "MANIFESTS_AS", true, "Reaction");
  const reactionIds = new Set(reactions.map((n) => n.id));
  const targetIds = new Set([focus.id, ...reactionIds]);

  const situationIds = new Set<string>();
  const sitEdges = new Map<string, Set<string>>();
  const addSitReason = (id: string, label: string) => {
    situationIds.add(id);
    const set = sitEdges.get(id) ?? new Set<string>();
    set.add(label);
    sitEdges.set(id, set);
  };
  for (const s of linkedNodes(graph, focus.id, "CONTEXT_OF", false, "Situation")) addSitReason(s.id, edgeLabel.CONTEXT_OF);
  for (const e of graph.edges) {
    if (e.type === "TRIGGERS" && reactionIds.has(e.target)) {
      const src = graph.nodes.find((n) => n.id === e.source);
      if (src?.class === "Situation") addSitReason(src.id, `${edgeLabel.TRIGGERS} reaction`);
    }
  }
  for (const [id, labels] of sitEdges) reasons[id] = [...labels].join(" · ");
  const situations = [...situationIds].map((id) => graph.nodes.find((n) => n.id === id)!).sort(byFirstTurn);

  const plans = linkedNodes(graph, focus.id, "ADDRESSES", false, "Plan");
  for (const p of plans) reasons[p.id] = `${edgeLabel.ADDRESSES} concern`;

  const copings = graph.nodes
    .filter((n) => n.class === "Coping" && graph.edges.some((e) => e.type === "MITIGATES" && e.source === n.id && targetIds.has(e.target)))
    .sort(byFirstTurn);
  for (const c of copings) {
    const hitConcern = graph.edges.some((e) => e.type === "MITIGATES" && e.source === c.id && e.target === focus.id);
    const hitRxn = graph.edges.some((e) => e.type === "MITIGATES" && e.source === c.id && reactionIds.has(e.target));
    reasons[c.id] = `${edgeLabel.MITIGATES} ${[hitConcern && "concern", hitRxn && "reaction"].filter(Boolean).join(" & ")}`;
  }

  const interventions = graph.nodes
    .filter((n) => n.class === "Intervention" && graph.edges.some((e) => e.type === "TARGETS" && e.source === n.id && targetIds.has(e.target)))
    .sort(byFirstTurn);
  for (const iv of interventions) {
    const hitConcern = graph.edges.some((e) => e.type === "TARGETS" && e.source === iv.id && e.target === focus.id);
    const hitRxn = graph.edges.some((e) => e.type === "TARGETS" && e.source === iv.id && reactionIds.has(e.target));
    reasons[iv.id] = `${edgeLabel.TARGETS} ${[hitConcern && "concern", hitRxn && "reaction"].filter(Boolean).join(" & ")}`;
  }

  const contextTargets = new Set([focus.id, ...reactionIds, ...situationIds]);
  const clientFacts = graph.nodes
    .filter((n) => n.class === "ClientFact" && graph.edges.some((e) => e.type === "ABOUT" && e.source === n.id && contextTargets.has(e.target)))
    .sort(byFirstTurn);
  for (const cf of clientFacts) {
    const hitConcern = graph.edges.some((e) => e.type === "ABOUT" && e.source === cf.id && e.target === focus.id);
    reasons[cf.id] = `${edgeLabel.ABOUT} ${hitConcern ? "concern" : "context"}`;
  }

  const cells = [
    { label: "Context", count: situations.length, empty: "no context recorded", rule: "Situation → Concern / Reaction" },
    { label: "Reactions", count: reactions.length, empty: "no reaction linked", rule: "Concern → Reaction" },
    { label: "Coping", count: copings.length, empty: "no coping recorded", rule: "Coping → Concern / Reaction" },
    { label: "Plan", count: plans.length, empty: "no plan agreed", rule: "Agreed Plan → Concern" },
  ];
  return { concerns, focus, situations, reactions, plans, copings, interventions, clientFacts, reasons, cells, missing: cells.filter((c) => c.count === 0) };
}

export type InterventionMoveDetail = {
  node: MemoNode;
  targets: MemoNode[];
  elicits: MemoNode[];
};

export type InterventionStat = {
  skill: string;
  count: number;
  targets: number;
  elicits: number;
  elicited: MemoNode[];
  moves: InterventionMoveDetail[];
};

export function analyzeInterventionProductivity(graph: MemoGraph): InterventionStat[] {
  const interventions = graph.nodes.filter((n) => n.class === "Intervention").sort(byFirstTurn);
  const groups = new Map<string, InterventionStat>();
  for (const iv of interventions) {
    const skill = (iv.props as { skill?: string }).skill ?? "unspecified";
    const g = groups.get(skill) ?? { skill, count: 0, targets: 0, elicits: 0, elicited: [], moves: [] };
    g.count += 1;
    const moveTargets: MemoNode[] = [];
    const moveElicits: MemoNode[] = [];
    for (const e of graph.edges) {
      if (e.source !== iv.id) continue;
      if (e.type === "TARGETS") {
        g.targets += 1;
        const t = graph.nodes.find((n) => n.id === e.target);
        if (t) moveTargets.push(t);
      }
      if (e.type === "ELICITS") {
        g.elicits += 1;
        const t = graph.nodes.find((n) => n.id === e.target);
        if (t) {
          g.elicited.push(t);
          moveElicits.push(t);
        }
      }
    }
    g.moves.push({ node: iv, targets: moveTargets, elicits: moveElicits });
    groups.set(skill, g);
  }
  return [...groups.values()].sort((a, b) => b.elicits - a.elicits || b.targets - a.targets || b.count - a.count || a.skill.localeCompare(b.skill));
}

// --- Sync clinician KG edits back to MemoGraph ----------------------------

/** Propagate a clinician's node/edge edit from NodeEditModal back into `MemoGraph` so the Analysis tab stays in sync. */
export function applyLegacyEditToMemo(graph: MemoGraph, node: KgNode, touchingEdges: KgEdge[]): MemoGraph {
  const turnMatch = /^Turn\s+(\d+)$/i.exec(node.time.trim());
  const editedTurn = turnMatch ? Number(turnMatch[1]) : undefined;

  const nodes = graph.nodes.map((m) => {
    if (m.id !== node.id) return m;
    const nextProps = { ...m.props };
    // Only overwrite `props.text` when the clinician actually changed the label (so full MEMO text isn't truncated).
    if (m.class !== "RiskItem" && node.label !== shortLabel(m)) {
      nextProps.text = node.label;
    }
    const nextTurns = editedTurn !== undefined && !m.evidenceTurns.includes(editedTurn)
      ? [editedTurn, ...m.evidenceTurns]
      : m.evidenceTurns;
    return { ...m, props: nextProps, evidenceTurns: nextTurns };
  });

  // Preserve structural/untouched edges; replace non-structural edges touching `node.id` where relation maps cleanly.
  const keptEdges = graph.edges.filter((e) => {
    if (e.type === "HAS_STAGE" || e.type === "DISCUSSES") return true;
    return e.source !== node.id && e.target !== node.id;
  });

  const mappedEdges: MemoEdge[] = [];
  for (const [from, to, relation] of touchingEdges) {
    const existing = graph.edges.find((e) => e.source === from && e.target === to && edgeLabel[e.type].toLowerCase() === relation.toLowerCase());
    if (existing) {
      mappedEdges.push(existing);
      continue;
    }
    const type = edgeTypeByLabel.get(relation.toLowerCase());
    if (type && type !== "HAS_STAGE" && type !== "DISCUSSES") {
      mappedEdges.push({ type, source: from, target: to, props: {} });
    }
  }

  return { ...graph, nodes, edges: [...keptEdges, ...mappedEdges] };
}

/** Remove a deleted node and its touching edges from `MemoGraph`. */
export function removeLegacyNodeFromMemo(graph: MemoGraph, nodeId: string): MemoGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => n.id !== nodeId),
    edges: graph.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
  };
}
