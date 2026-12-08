import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { askKg } from "../../api/mock/rag.ts";
import type { Patient } from "../../types.ts";
import { stageHeightFor, STAGE_H } from "./graphLayout.ts";
import {
  analyzeConcernCoverage,
  analyzeInterventionProductivity,
  applyLegacyEditToMemo,
  memoSessionSummary,
  memoToLegacy,
  memoTranscriptLines,
  parseMemoGraphJson,
  parseCsv,
  removeLegacyNodeFromMemo,
  type MemoEdge,
  type MemoGraph,
  type MemoNode,
} from "./memoHelpers.ts";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, "../../data");

test("parseMemoGraphJson imports one validated MEMO session without inventing transcript data", () => {
  const source = JSON.stringify({
    meta: { schema_version: "memo_hill_v1", source: "session.csv" },
    nodes: [
      { id: "session_1", class: "Session", props: { summary: "Session summary" }, evidenceTurns: [] },
      { id: "conc_1", class: "Concern", props: { rank: "primary", text: "Concern text" }, evidenceTurns: [4] },
    ],
    edges: [{ type: "DISCUSSES", source: "session_1", target: "conc_1" }],
  });
  const graph = parseMemoGraphJson(source);
  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.edges[0]?.type, "DISCUSSES");
  assert.deepEqual(graph.transcript, {});
  assert.throws(() => parseMemoGraphJson(JSON.stringify({ meta: { schema_version: "other" }, nodes: [], edges: [] })), /memo_hill_v1/);
  assert.throws(() => parseMemoGraphJson(JSON.stringify({ meta: { schema_version: "memo_hill_v1" }, nodes: [{ id: "conc_1", class: "Concern", props: {}, evidenceTurns: [] }], edges: [] })), /exactly one session/);
});

function loadBundledMemoGraph(): MemoGraph {
  const rawJson = JSON.parse(readFileSync(resolve(dataDir, "memo_session_6.json"), "utf8")) as {
    meta?: Record<string, unknown>;
    nodes: MemoNode[];
    edges: MemoEdge[];
  };
  const rawCsv = readFileSync(resolve(dataDir, "memo_session_6.csv"), "utf8");
  return {
    meta: rawJson.meta ?? {},
    nodes: rawJson.nodes,
    edges: rawJson.edges,
    transcript: parseCsv(rawCsv),
  };
}

test("parseCsv parses quoted fields, BOM, speaker mapping, and skips summary metadata rows", () => {
  const csv = [
    "\uFEFFUtterance,Sub topic,ID,Type,Dialogue_Act,Emotion",
    '"Hi, Sasha",inactive,6_0,T,gt,',
    '"I feel ""nervous"".",symp,6_1,P,id,',
    "summary,ignored,,,,",
  ].join("\r\n");
  const turns = parseCsv(csv);
  assert.equal(Object.keys(turns).length, 2);
  assert.deepEqual(turns[0], { speaker: "clinician", text: "Hi, Sasha" });
  assert.deepEqual(turns[1], { speaker: "patient", text: 'I feel "nervous".' });
});

test("bundled Sasha session parses 54 transcript turns and converts all 19 content nodes + non-structural edges", () => {
  const graph = loadBundledMemoGraph();
  const lines = memoTranscriptLines(graph);
  assert.equal(lines.length, 54);
  assert.equal(lines[0]?.time, "Turn 0");
  assert.equal(lines[53]?.time, "Turn 53");

  const legacy = memoToLegacy(graph, 1);
  assert.equal(legacy.nodes.length, 19);
  assert.equal(legacy.edges.length, 27);

  // Columns 1, 2, and 3 each have >3 nodes, so stageHeightFor must expand past STAGE_H (350).
  assert.ok(legacy.nodes.some((n) => n.id === "cop_3" && n.row === 5));
  assert.ok(stageHeightFor(legacy.nodes) > STAGE_H);

  for (const node of legacy.nodes) {
    assert.ok(node.keywords.length > 0, `expected keywords on ${node.id}`);
  }
});

test("memoSessionSummary extracts gist, keyPoints, interventions, and agreed plans", () => {
  const graph = loadBundledMemoGraph();
  const summary = memoSessionSummary(graph, 1);
  assert.ok(summary);
  assert.equal(summary.session, 1);
  assert.match(summary.gist, /Sasha reports escalating physiological anxiety/);
  assert.ok(summary.keyPoints.length >= 10);
  assert.equal(summary.interventions.length, 4);
  assert.deepEqual(summary.homework, ["referral: Get set up with a treatment specialist within the next few days."]);
});

test("bundled Sasha ConcernCoverage and InterventionProductivity provide full explainable data", () => {
  const graph = loadBundledMemoGraph();

  // Primary concern: full coverage across all 4 cells + clientFacts + provenance reasons
  const primary = analyzeConcernCoverage(graph, "conc_1");
  assert.equal(primary.situations.length, 2);
  assert.equal(primary.reactions.length, 2);
  assert.equal(primary.copings.length, 2);
  assert.equal(primary.plans.length, 1);
  assert.equal(primary.interventions.length, 3);
  assert.equal(primary.clientFacts.length, 2);
  assert.equal(primary.missing.length, 0);
  assert.equal(primary.reasons["sit_1"], "context of · triggers reaction");
  assert.equal(primary.reasons["cop_1"], "mitigates reaction");
  assert.equal(primary.reasons["cop_2"], "mitigates concern");

  // Secondary concern: demonstrates a real coverage gap ("no plan agreed")
  const secondary = analyzeConcernCoverage(graph, "conc_2");
  assert.equal(secondary.situations.length, 1);
  assert.equal(secondary.reactions.length, 1);
  assert.equal(secondary.copings.length, 1);
  assert.equal(secondary.plans.length, 0);
  assert.deepEqual(secondary.missing.map((m) => m.label), ["Plan"]);

  // Intervention productivity: 4 distinct skills with move-level targets/elicits
  const prod = analyzeInterventionProductivity(graph);
  assert.equal(prod.length, 4);
  const interp = prod.find((p) => p.skill === "interpretation")!;
  assert.equal(interp.targets, 2);
  assert.equal(interp.elicits, 2);
  assert.equal(interp.moves.length, 1);
  assert.equal(interp.moves[0]?.targets.length, 2);
  assert.equal(interp.moves[0]?.elicits.length, 2);
});

test("analyzeConcernCoverage includes Coping MITIGATES on Reactions and Situation TRIGGERS on Reactions", () => {
  const synthetic: MemoGraph = {
    meta: {},
    transcript: {},
    nodes: [
      { id: "conc_1", class: "Concern", props: { text: "Panic", rank: "primary", domain: ["anxiety/stress"] }, evidenceTurns: [1] },
      { id: "rxn_1", class: "Reaction", props: { text: "Heart races", channel: "physiological" }, evidenceTurns: [2] },
      { id: "sit_1", class: "Situation", props: { text: "Crowded train", temporality: "present" }, evidenceTurns: [1] },
      { id: "cop_1", class: "Coping", props: { text: "4-7-8 breathing" }, evidenceTurns: [3] },
      { id: "plan_1", class: "Plan", props: { text: "Practice breathing", kind: "homework", status: "agreed" }, evidenceTurns: [4] },
      { id: "iv_1", class: "Intervention", props: { text: "Guided breathing", skill: "direct guidance" }, evidenceTurns: [3] },
    ],
    edges: [
      { type: "MANIFESTS_AS", source: "conc_1", target: "rxn_1" },
      { type: "TRIGGERS", source: "sit_1", target: "rxn_1" },
      { type: "MITIGATES", source: "cop_1", target: "rxn_1" },
      { type: "ADDRESSES", source: "plan_1", target: "conc_1" },
      { type: "TARGETS", source: "iv_1", target: "rxn_1" },
      { type: "ELICITS", source: "iv_1", target: "cop_1" },
    ],
  };

  const cov = analyzeConcernCoverage(synthetic);
  assert.equal(cov.situations.map((n) => n.id).join(","), "sit_1");
  assert.equal(cov.reactions.map((n) => n.id).join(","), "rxn_1");
  assert.equal(cov.copings.map((n) => n.id).join(","), "cop_1");
  assert.equal(cov.plans.map((n) => n.id).join(","), "plan_1");
  assert.equal(cov.interventions.map((n) => n.id).join(","), "iv_1");
  assert.equal(cov.missing.length, 0);

  const prod = analyzeInterventionProductivity(synthetic);
  assert.equal(prod.length, 1);
  assert.equal(prod[0]?.targets, 1);
  assert.equal(prod[0]?.elicits, 1);
  assert.equal(prod[0]?.elicited[0]?.id, "cop_1");
});

test("applyLegacyEditToMemo and removeLegacyNodeFromMemo keep MemoGraph in sync", () => {
  const graph = loadBundledMemoGraph();
  const legacy = memoToLegacy(graph, 1);
  const conc1 = legacy.nodes.find((n) => n.id === "conc_1")!;
  const touching = legacy.edges.filter(([from, to]) => from === "conc_1" || to === "conc_1");
  const edited = applyLegacyEditToMemo(
    graph,
    { ...conc1, label: "Updated concern label", time: "Turn 17" },
    touching,
  );
  assert.equal(edited.nodes.find((n) => n.id === "conc_1")?.props.text, "Updated concern label");
  assert.ok(edited.nodes.some((n) => n.id === "s_exploration"));

  const removed = removeLegacyNodeFromMemo(edited, "rxn_1");
  assert.equal(removed.nodes.some((n) => n.id === "rxn_1"), false);
  assert.equal(removed.edges.some((e) => e.source === "rxn_1" || e.target === "rxn_1"), false);
});

test("askKg answers both English and Thai MEMO queries with valid evidence nodes and sources", () => {
  const graph = loadBundledMemoGraph();
  const legacy = memoToLegacy(graph, 1);
  const sasha: Patient = {
    id: "sasha",
    name: "คุณซาช่า",
    initials: "ซช",
    age: 31,
    occupation: "พนักงานบริษัท",
    hn: "HN-240061",
    status: "ควรติดตาม",
    color: "coral",
    askExample: "Primary concern of Sasha?",
    sessions: [{ number: 1, date: "2026-12-06", duration: 50, summary: "Presentation anxiety", insight: "Session 1" }],
    nodes: legacy.nodes,
    edges: legacy.edges,
    memoGraph: graph,
  };

  for (const question of [
    "Primary concern of Sasha?",
    "สรุปเคสนี้ให้หน่อย",
    "อะไรเป็นตัวกระตุ้นอาการหลัก?",
    "ปัจจัยปกป้องมีอะไรบ้าง?",
    "อาการเปลี่ยนไปอย่างไรตั้งแต่ Session แรก?",
    "shaky voice",
    "substance risk",
  ]) {
    const res = askKg(sasha, question);
    assert.ok(res.text.length > 0, `empty answer for ${question}`);
    assert.ok(res.sources.length > 0, `expected sources for "${question}", got: ${res.text}`);
    assert.ok(res.evidence.length > 0, `expected evidence for "${question}"`);
    for (const id of res.sources) {
      assert.ok(sasha.nodes.some((n) => n.id === id), `source ${id} missing from patient.nodes`);
    }
  }
});
