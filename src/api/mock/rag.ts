import type { KgNode, NodeType, Patient, RagAnswer } from "../../types";
import {
  analyzeConcernCoverage,
  byFirstTurn,
  classLabel,
  edgeLabel,
  nodeChip,
  nodeText,
  type MemoGraph,
  type MemoNode,
} from "../../features/workspace/memoHelpers.ts";
import { thaiDate } from "../../lib/date.ts";

// Retrieval over the Knowledge Graph: match the question to nodes (keywords, labels, node types), detect what is being
// asked (causes, effects, protective factors, progress, a session, a summary), walk the graph edges, and answer only
// from what was retrieved, citing nodes and transcript quotes. Answers are templated; a real backend would run this
// server-side (POST /patients/:id/kg/ask) and could hand the same retrieved nodes to an LLM to write freer prose.

const intents = {
  protective: ["ปัจจัยปกป้อง", "ปกป้อง", "อะไรช่วย", "ช่วยให้", "ช่วยลด", "จุดแข็ง", "แหล่งสนับสนุน", "ทรัพยากร"],
  cause: ["ตัวกระตุ้น", "กระตุ้น", "สาเหตุ", "ต้นเหตุ", "ทำไม", "เพราะอะไร", "มาจาก", "อะไรทำให้", "trigger"],
  effect: ["ส่งผล", "ผลกระทบ", "นำไปสู่", "ทำให้เกิด", "ผลที่ตามมา", "ผลต่อ", "กระทบ"],
  progress: ["ดีขึ้น", "แย่ลง", "เปลี่ยนแปลง", "เปลี่ยนไป", "ความก้าวหน้า", "พัฒนาการ", "แนวโน้ม", "ลดลง", "คะแนน", "ความรุนแรง", "progress"],
  latest: ["ล่าสุด", "ครั้งก่อน", "ครั้งที่แล้ว"],
  summary: ["สรุป", "ภาพรวม", "overview", "เล่าเคส"],
};

const typeWords: [string[], NodeType][] = [
  [["ความคิด", "ความเชื่อ", "แก่น"], "ความคิด"],
  [["อารมณ์", "ความรู้สึก"], "อารมณ์"],
  [["พฤติกรรม"], "พฤติกรรม"],
  [["อาการ"], "อาการ"],
  [["เหตุการณ์", "สถานการณ์"], "เหตุการณ์"],
  [["ปัจจัยปกป้อง"], "ปัจจัยปกป้อง"],
];

// Thai has no spaces between words, so matching works on substrings of the question with spaces and punctuation removed.
const compact = (text: string) => text.toLowerCase().replace(/[\s“”"'?!.,]/g, "");
const quoteLabel = (node: KgNode) => (node.label.startsWith("“") ? node.label : `“${node.label}”`);
const unique = <T>(items: T[]) => [...new Set(items)];
const lines = (...items: (string | false | 0 | undefined)[]) => items.filter((item): item is string => typeof item === "string");

function scoreNode(node: KgNode, question: string) {
  const keywordScore = node.keywords.reduce((sum, word) => (question.includes(compact(word)) ? sum + word.length : sum), 0);
  return keywordScore + (question.includes(compact(node.label)) ? 20 : 0);
}

export function askKg(patient: Patient, question: string): RagAnswer {
  if (patient.memoGraph) return askMemoKg(patient, patient.memoGraph, question);
  const { nodes, edges, sessions, name, summary } = patient;
  if (!nodes.length) return { text: `ยังไม่มี Knowledge Graph ของ${name} จึงยังค้นหาคำตอบไม่ได้`, bullets: ["อัปโหลด Transcript หลังการพูดคุย ระบบจะสร้างแผนผังความเข้าใจและใช้ตอบคำถามได้"], evidence: [], sources: [], meta: "ไม่มีข้อมูลใน Knowledge Graph" };

  const q = compact(question);
  const has = (words: string[]) => words.some((word) => q.includes(compact(word)));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parents = (node: KgNode) => edges.filter(([, to]) => to === node.id).flatMap(([from]) => byId.get(from) ?? []);
  const children = (node: KgNode) => edges.filter(([from]) => from === node.id).flatMap(([, to]) => byId.get(to) ?? []);
  const isHelper = (node: KgNode) => node.type === "ปัจจัยปกป้อง";
  // Answers quote the graph as triples: "source —relation→ target".
  const relation = (from: KgNode, to: KgNode) => edges.find(([a, b]) => a === from.id && b === to.id)?.[2] ?? "";
  const triple = (from: KgNode, to: KgNode) => `${from.label} —${relation(from, to)}→ ${to.label}`;
  const chainText = (chain: KgNode[]) => chain.map((node, index) => (index ? ` —${relation(chain[index - 1], node)}→ ${node.label}` : node.label)).join("");
  const latest = sessions[sessions.length - 1];
  const typed = typeWords.filter(([words]) => has(words)).map(([, type]) => type);
  const ranked = nodes.map((node) => ({ node, score: scoreNode(node, q) + (typed.includes(node.type) ? 3 : 0) })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
  const focus = ranked.filter((item) => item.score >= ranked[0].score / 2).slice(0, 3).map((item) => item.node);

  const chainsInto = (target: KgNode) => {
    const found: KgNode[][] = [];
    const walk = (chain: KgNode[]) => {
      const next = parents(chain[0]).filter((node) => !isHelper(node) && !chain.includes(node));
      if (!next.length || chain.length > 4) { if (chain.length > 1) found.push(chain); return; }
      next.forEach((node) => walk([node, ...chain]));
    };
    walk([target]);
    return found;
  };
  const chainsFrom = (start: KgNode) => {
    const found: KgNode[][] = [];
    const walk = (chain: KgNode[]) => {
      const next = children(chain[chain.length - 1]).filter((node) => !chain.includes(node));
      if (!next.length || chain.length > 4) { if (chain.length > 1) found.push(chain); return; }
      next.forEach((node) => walk([...chain, node]));
    };
    walk([start]);
    return found;
  };
  const answer = (text: string, bullets: string[], cited: KgNode[], evidence: KgNode[] = cited): RagAnswer => {
    const sources = unique(cited).map((node) => node.id);
    const quotes = unique(evidence).slice(0, 3);
    const sessionCount = unique(quotes.map((node) => node.session)).length;
    return { text, bullets, evidence: quotes, sources, meta: `ค้นจาก ${nodes.length} โหนด · อ้างอิง ${sources.length} โหนด${sessionCount ? ` จาก ${sessionCount} Session` : ""}` };
  };

  if (has(intents.protective)) {
    const helpers = nodes.filter(isHelper);
    if (!helpers.length) return answer(`ยังไม่พบปัจจัยปกป้องใน Knowledge Graph ของ${name}`, ["ลองสอบถามแหล่งสนับสนุน เช่น ครอบครัว เพื่อน หรือกิจกรรมที่ช่วยให้รู้สึกดีขึ้นใน Session ถัดไป"], []);
    return answer(
      `ปัจจัยปกป้องของ${name}ที่พบใน Knowledge Graph มี ${helpers.length} อย่าง`,
      lines(...helpers.flatMap((node) => (children(node).length ? children(node).map((child) => triple(node, child)) : [node.label])), summary && `ภาพรวม: ${summary.protective} — ${summary.protectiveNote}`),
      [...helpers, ...helpers.flatMap(children)], helpers);
  }

  if (has(intents.cause)) {
    const target = focus.find((node) => node.type !== "เหตุการณ์" && !isHelper(node));
    if (!target) {
      const triggers = nodes.filter((node) => node.type === "เหตุการณ์");
      return answer(
        `ตัวกระตุ้นใน Knowledge Graph ของ${name} มี ${triggers.length} เหตุการณ์`,
        triggers.flatMap((node) => children(node).map((child) => `${triple(node, child)}${node.since > 1 ? ` (พบใหม่ใน Session ${node.since})` : ""}`)),
        [...triggers, ...triggers.flatMap(children)], triggers);
    }
    const chains = chainsInto(target);
    const helpers = parents(target).filter(isHelper);
    if (!chains.length) return answer(`ยังไม่พบต้นเหตุของ ${quoteLabel(target)} ใน Knowledge Graph`, [`${target.label} เป็น${target.category} พบตั้งแต่ Session ${target.since}`], [target]);
    return answer(
      `${quoteLabel(target)} มีต้นทางจาก ${chains.length} เส้นทางใน Knowledge Graph`,
      lines(...chains.map((chain) => chainText(chain) + (chain[0].since > 1 ? ` (เริ่มพบใน Session ${chain[0].since})` : "")), ...helpers.map((node) => triple(node, target))),
      [...chains.flat(), ...helpers], [...chains.map((chain) => chain[0]), target, ...chains.flat()]);
  }

  if (has(intents.effect)) {
    const start = focus[0] ?? nodes.find((node) => node.type === "เหตุการณ์") ?? nodes[0];
    const chains = chainsFrom(start);
    if (!chains.length) return answer(`ยังไม่พบผลที่ตามมาของ ${quoteLabel(start)} ใน Knowledge Graph`, [`${start.label} เป็น${start.category} พบตั้งแต่ Session ${start.since}`], [start]);
    return answer(`${quoteLabel(start)} ส่งผลต่อเนื่องใน ${chains.length} เส้นทาง`, chains.map(chainText), chains.flat(), [start, ...chains.map((chain) => chain[chain.length - 1])]);
  }

  if (has(intents.progress)) {
    // Change is told from the trends noted on KG nodes and each session's insight, not from a severity rating.
    const tracked = (focus.some((node) => node.score) ? focus : nodes).filter((node) => node.score);
    return answer(
      `ความเปลี่ยนแปลงของ${name}ตลอด ${sessions.length} Session`,
      [...tracked.map((node) => `${node.label}: ${node.score}`), ...sessions.map((session) => session.insight)],
      tracked, [...tracked.filter((node) => node.session === latest.number), ...tracked]);
  }

  const sessionNo = Number(q.match(/(?:session|เซสชัน|เซสชั่น|ครั้งที่)(\d+)/)?.[1] ?? 0) || (has(intents.latest) ? latest.number : 0);
  if (sessionNo) {
    const record = sessions.find((session) => session.number === sessionNo);
    if (!record) return answer(`ไม่พบ Session ${sessionNo} — ${name}มีทั้งหมด ${sessions.length} Session`, [], []);
    const related = nodes.filter((node) => node.session === sessionNo || node.since === sessionNo);
    const fresh = nodes.filter((node) => node.since === sessionNo && sessionNo > 1);
    return answer(
      `Session ${sessionNo}${record.date ? ` (${thaiDate(record.date)})` : ""}: ${record.summary}`,
      lines(record.insight, fresh.length > 0 && `ประเด็นใหม่: ${fresh.map((node) => node.label).join(", ")}`),
      related, related.filter((node) => node.session === sessionNo));
  }

  if (has(intents.summary)) {
    const loop = nodes.filter((node) => node.type === "เหตุการณ์").flatMap(chainsFrom).sort((a, b) => b.length - a.length)[0] ?? [];
    const helpers = nodes.filter(isHelper);
    return answer(
      `สรุปเคส${name} จาก ${sessions.length} Session และ ${nodes.length} ประเด็นใน Knowledge Graph`,
      lines(
        summary && `อาการหลัก: ${summary.symptom}`,
        summary && `แก่นความเชื่อ: ${summary.belief} — ${summary.beliefNote}`,
        loop.length > 0 && `วงจรหลัก: ${chainText(loop)}`,
        helpers.length > 0 && `ปัจจัยปกป้อง: ${helpers.map((node) => node.label).join(", ")}`,
        `ล่าสุด Session ${latest.number}: ${latest.summary}`,
      ),
      [...loop, ...helpers], nodes.filter((node) => node.session === latest.number));
  }

  const target = focus[0];
  if (target) {
    const causes = parents(target).filter((node) => !isHelper(node));
    const effects = children(target);
    const helpers = parents(target).filter(isHelper);
    return answer(
      `${quoteLabel(target)} เป็น${target.category} พบตั้งแต่ Session ${target.since}`,
      lines(
        ...causes.map((node) => triple(node, target)),
        ...effects.map((node) => triple(target, node)),
        ...helpers.map((node) => triple(node, target)),
        target.score && `แนวโน้มล่าสุด: ${target.score}`,
        ...focus.slice(1).map((node) => `เกี่ยวข้อง: ${node.label} (${node.type})`),
      ),
      [target, ...causes, ...effects, ...helpers, ...focus.slice(1)], focus);
  }

  return {
    text: `ไม่พบข้อมูลที่ตรงกับคำถามนี้ใน Knowledge Graph ของ${name}`,
    bullets: [`ลองระบุประเด็นในแผนผัง เช่น ${nodes.slice(0, 3).map(quoteLabel).join(", ")}`, "หรือถามเรื่องตัวกระตุ้น ปัจจัยปกป้อง ความเปลี่ยนแปลง หรือสรุปราย Session"],
    evidence: [], sources: [], meta: `ค้นจาก ${nodes.length} โหนด · ไม่พบข้อมูลที่เกี่ยวข้อง`,
  };
}

// --- MEMO v3 Knowledge Graph RAG ---------------------------------------------------------------------------

const memoIntents = {
  summary: ["สรุป", "ภาพรวม", "เล่าเคส", "overview", "summary", "recap"],
  concern: ["concern", "primary", "secondary", "ประเด็นหลัก", "อาการหลัก", "ปัญหาหลัก", "ปัญหา"],
  trigger: ["ตัวกระตุ้น", "กระตุ้น", "สาเหตุ", "ต้นเหตุ", "ทำไม", "เพราะอะไร", "trigger", "cause", "situation", "context", "when"],
  protective: ["ปัจจัยปกป้อง", "ปกป้อง", "อะไรช่วย", "ช่วยให้", "ช่วยลด", "รับมือ", "แผน", "การบ้าน", "protective", "coping", "help", "plan", "referral", "homework", "intervention", "skill"],
  progress: ["ดีขึ้น", "แย่ลง", "เปลี่ยนแปลง", "เปลี่ยนไป", "ความก้าวหน้า", "พัฒนาการ", "แนวโน้ม", "ล่าสุด", "progress", "change", "stage", "session"],
  risk: ["เสี่ยง", "ทำร้าย", "ฆ่าตัวตาย", "สารเสพติด", "แอลกอฮอล์", "ดื่ม", "risk", "suicide", "harm", "substance", "alcohol", "drink"],
};

const QUERY_STOPWORDS = new Set([
  "the", "and", "for", "are", "was", "were", "what", "who", "how", "why", "when", "where",
  "which", "does", "did", "has", "have", "had", "with", "about", "from", "into", "this",
  "that", "these", "those", "there", "here", "tell", "show", "give", "list", "any",
  "sasha", "client", "patient", "her", "she", "his", "they", "their", "session",
]);

function queryTokens(question: string): string[] {
  return question
    .toLowerCase()
    .split(/[^a-z0-9\u0E00-\u0E7F/+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !QUERY_STOPWORDS.has(t));
}

function askMemoKg(patient: Patient, graph: MemoGraph, question: string): RagAnswer {
  const { nodes: kgNodes, name, sessions } = patient;
  const contentNodes = graph.nodes.filter((n) => n.class !== "Session" && n.class !== "Stage").sort(byFirstTurn);
  if (!contentNodes.length || !kgNodes.length) {
    return {
      text: `ยังไม่มีข้อมูล Knowledge Graph สำหรับ ${name}`,
      bullets: ["อัปโหลด Transcript เพื่อสร้างโหนดใน MEMO Knowledge Graph"],
      evidence: [],
      sources: [],
      meta: "ไม่มีข้อมูลใน Knowledge Graph",
    };
  }

  const kgById = new Map(kgNodes.map((n) => [n.id, n]));
  const memoById = new Map(graph.nodes.map((n) => [n.id, n]));
  const q = compact(question);
  const tokens = queryTokens(question);
  const has = (words: string[]) => words.some((w) => q.includes(compact(w)));
  const toKg = (list: MemoNode[]) => unique(list.map((m) => kgById.get(m.id)).filter((n): n is KgNode => Boolean(n)));

  const buildAnswer = (text: string, bullets: string[], cited: MemoNode[], evidence: MemoNode[] = cited): RagAnswer => {
    const citedKg = toKg(cited);
    const evidenceKg = toKg(evidence).slice(0, 3);
    const sources = citedKg.map((n) => n.id);
    const sessionCount = unique(evidenceKg.map((n) => n.session)).length;
    return {
      text,
      bullets: bullets.filter(Boolean),
      evidence: evidenceKg,
      sources,
      meta: `ค้นจาก MEMO KG ${contentNodes.length} โหนด · อ้างอิง ${sources.length} โหนด${sessionCount ? ` จาก ${sessionCount} Session` : ""}`,
    };
  };

  const describeEdge = (sourceId: string, rel: string, targetId: string) => {
    const s = memoById.get(sourceId);
    const t = memoById.get(targetId);
    if (!s || !t) return "";
    return `${classLabel[s.class]} (${nodeText(s).slice(0, 60)}) —${rel}→ ${classLabel[t.class]} (${nodeText(t).slice(0, 60)})`;
  };

  const formatNodeBullet = (n: MemoNode) => {
    const chip = nodeChip(n);
    const turn = n.evidenceTurns[0];
    const tag = chip ? `${classLabel[n.class]} · ${chip}` : classLabel[n.class];
    return `[${tag}] ${nodeText(n)}${typeof turn === "number" ? ` (Turn ${turn})` : ""}`;
  };

  // 1) Risk check (specific safety/substance questions)
  if (has(memoIntents.risk)) {
    const risks = contentNodes.filter((n) => n.class === "RiskItem");
    const substanceRelated = contentNodes.filter((n) => /drink|alcohol|substance/i.test(nodeText(n)));
    if (risks.length || substanceRelated.length) {
      const items = unique([...risks, ...substanceRelated]);
      return buildAnswer(
        `พบประเด็นที่เกี่ยวข้องกับความเสี่ยง/สารเสพติดของ${name} ${items.length} รายการ`,
        items.map(formatNodeBullet),
        items,
      );
    }
    return buildAnswer(
      `ยังไม่พบโหนด RiskItem ใน MEMO Knowledge Graph ของ${name}`,
      ["ใน MEMO ontology จะสร้าง RiskItem เฉพาะเมื่อมีการพูดถึงความเสี่ยง (เช่น การทำร้ายตนเองหรือการใช้สาร) อย่างชัดเจนในบทสนทนา"],
      [],
    );
  }

  // 2) Concern questions (e.g. "Primary concern of Sasha?")
  if (has(memoIntents.concern)) {
    const cov = analyzeConcernCoverage(graph);
    if (!cov.focus) {
      return buildAnswer(`ยังไม่พบ Concern ใน Knowledge Graph ของ${name}`, [], []);
    }
    const showAll = !q.includes("primary") && !q.includes("หลัก") && cov.concerns.length > 1;
    const targets = showAll ? cov.concerns : [cov.focus];
    const cited: MemoNode[] = [
      ...targets,
      ...cov.situations,
      ...cov.reactions,
      ...cov.copings,
      ...cov.plans,
      ...cov.interventions,
    ];
    const bullets = lines(
      ...targets.map(formatNodeBullet),
      cov.situations.length > 0 && `Context: ${cov.situations.map(nodeText).join(" · ")}`,
      cov.reactions.length > 0 && `Reactions (${cov.reactions.length}): ${cov.reactions.map(nodeText).join(" · ")}`,
      cov.copings.length > 0 && `Coping (${cov.copings.length}): ${cov.copings.map(nodeText).join(" · ")}`,
      cov.plans.length > 0 && `Agreed plan: ${cov.plans.map(nodeText).join(" · ")}`,
      cov.interventions.length > 0 && `Interventions: ${cov.interventions.map(nodeText).join(" · ")}`,
      cov.missing.length > 0 && `Coverage gaps: ${cov.missing.map((m) => m.empty).join(", ")}`,
    );
    return buildAnswer(
      showAll
        ? `${name} มี ${cov.concerns.length} Concerns ใน MEMO KG (ประเด็นหลักคือ ${nodeChip(cov.focus) ?? "primary"})`
        : `Primary concern ของ${name}: ${nodeText(cov.focus)}`,
      bullets,
      cited,
      [cov.focus, ...cov.reactions, ...cov.plans],
    );
  }

  // 3) Protective factors / coping / plans / interventions
  if (has(memoIntents.protective)) {
    const plans = contentNodes.filter((n) => n.class === "Plan");
    const copings = contentNodes.filter((n) => n.class === "Coping");
    const interventions = contentNodes.filter((n) => n.class === "Intervention");
    const helpers = [...plans, ...copings, ...interventions];
    if (!helpers.length) {
      return buildAnswer(`ยังไม่พบ Coping, Plan หรือ Intervention ใน MEMO KG ของ${name}`, [], []);
    }
    const edgesOut = graph.edges.filter(
      (e) => (e.type === "MITIGATES" || e.type === "ADDRESSES" || e.type === "TARGETS" || e.type === "ELICITS") && helpers.some((h) => h.id === e.source),
    );
    const bullets = [
      ...plans.map(formatNodeBullet),
      ...copings.map(formatNodeBullet),
      ...interventions.map(formatNodeBullet),
      ...edgesOut.map((e) => describeEdge(e.source, edgeLabel[e.type], e.target)),
    ];
    return buildAnswer(
      `พบแผนการดูแล การรับมือ และ Intervention ของ${name} รวม ${helpers.length} รายการ (Plan ${plans.length} · Coping ${copings.length} · Intervention ${interventions.length})`,
      bullets,
      helpers,
      [...plans, ...copings, ...interventions],
    );
  }

  // 4) Triggers / causes / situations
  if (has(memoIntents.trigger)) {
    const situations = contentNodes.filter((n) => n.class === "Situation");
    if (situations.length) {
      const triggerEdges = graph.edges.filter(
        (e) => (e.type === "CONTEXT_OF" || e.type === "TRIGGERS") && situations.some((s) => s.id === e.source),
      );
      const linkedTargets = triggerEdges.map((e) => memoById.get(e.target)).filter((n): n is MemoNode => Boolean(n));
      return buildAnswer(
        `พบ Situation ที่เป็นตัวกระตุ้น/บริบทของ${name} ${situations.length} รายการ`,
        [...situations.map(formatNodeBullet), ...triggerEdges.map((e) => describeEdge(e.source, edgeLabel[e.type], e.target))],
        [...situations, ...linkedTargets],
        situations,
      );
    }
    // No standalone Situation nodes in this KG — surface contextual triggers documented in Concern / Intervention nodes.
    const contextual = contentNodes.filter(
      (n) => n.class === "Concern" || n.class === "Reaction" || /trigger|meeting|presentation/i.test(nodeText(n)),
    );
    return buildAnswer(
      `ยังไม่มีโหนด Situation แยกใน MEMO KG นี้ แต่พบตัวกระตุ้นและบริบทที่บันทึกอยู่ใน Concern/Intervention ดังนี้`,
      contextual.map(formatNodeBullet),
      contextual,
    );
  }

  // 5) Summary / overview
  if (has(memoIntents.summary)) {
    const sessionNode = graph.nodes.find((n) => n.class === "Session");
    const cov = analyzeConcernCoverage(graph);
    const plans = contentNodes.filter((n) => n.class === "Plan");
    const copings = contentNodes.filter((n) => n.class === "Coping");
    const summaryText = typeof sessionNode?.props.summary === "string"
      ? sessionNode.props.summary
      : (typeof graph.meta.reference_summary === "string" ? graph.meta.reference_summary : "");
    const bullets = lines(
      summaryText && `Session summary: ${summaryText}`,
      cov.focus && `Primary concern: ${nodeText(cov.focus)}`,
      ...cov.concerns.filter((c) => c.id !== cov.focus?.id).map(formatNodeBullet),
      cov.reactions.length > 0 && `Reactions: ${cov.reactions.map(nodeText).join(" · ")}`,
      copings.length > 0 && `Coping: ${copings.map(nodeText).join(" · ")}`,
      plans.length > 0 && `Agreed plan: ${plans.map(nodeText).join(" · ")}`,
    );
    const cited = unique([cov.focus, ...cov.reactions, ...copings, ...plans].filter((n): n is MemoNode => Boolean(n)));
    return buildAnswer(
      `สรุปเคส${name} จาก MEMO KG (${contentNodes.length} โหนด · ${sessions.length} Session)`,
      bullets,
      cited.length ? cited : contentNodes.slice(0, 3),
    );
  }

  // 6) Progress / session stages
  if (has(memoIntents.progress)) {
    const stages = graph.nodes.filter((n) => n.class === "Stage");
    const plans = contentNodes.filter((n) => n.class === "Plan");
    const primary = contentNodes.find((n) => n.class === "Concern" && n.props.rank === "primary") ?? contentNodes[0];
    const bullets = lines(
      `มีข้อมูลแล้ว ${sessions.length} Session (ยังไม่มี Session เปรียบเทียบก่อน-หลัง)`,
      ...stages.map((s) => `Stage ${String(s.props.name ?? s.id)}: Turn ${String(s.props.startTurn ?? "?")}–${String(s.props.endTurn ?? "?")}`),
      primary && formatNodeBullet(primary),
      ...plans.map(formatNodeBullet),
    );
    return buildAnswer(
      `ความคืบหน้าของ${name}: ขณะนี้มีข้อมูล ${sessions.length} Session`,
      bullets,
      unique([primary, ...plans].filter((n): n is MemoNode => Boolean(n))),
    );
  }

  // 7) General keyword/token search across MEMO nodes, properties, and supporting turns
  const scored = contentNodes.map((n) => {
    const kg = kgById.get(n.id);
    const turnText = n.evidenceTurns.map((t) => graph.transcript[t]?.text ?? "").join(" ").toLowerCase();
    const haystack = `${nodeText(n)} ${classLabel[n.class]} ${nodeChip(n) ?? ""} ${turnText}`.toLowerCase();
    const compactHaystack = compact(haystack);
    let score = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok) || compactHaystack.includes(tok)) score += tok.length;
    }
    if (kg) {
      for (const kw of kg.keywords) {
        const ck = compact(kw);
        if (ck && q.includes(ck)) score += kw.length;
      }
    }
    return { node: n, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);

  if (scored.length) {
    const top = scored.filter((item) => item.score >= scored[0].score / 2).slice(0, 3).map((item) => item.node);
    const topIds = new Set(top.map((n) => n.id));
    const relatedEdges = graph.edges.filter(
      (e) => e.type !== "HAS_STAGE" && e.type !== "DISCUSSES" && (topIds.has(e.source) || topIds.has(e.target)),
    );
    const neighbors = relatedEdges
      .flatMap((e) => [memoById.get(e.source), memoById.get(e.target)])
      .filter((n): n is MemoNode => Boolean(n))
      .filter((n) => !topIds.has(n.id));
    return buildAnswer(
      `พบข้อมูลที่เกี่ยวข้องกับคำถามใน MEMO KG ของ${name} (${top.length} โหนด)`,
      [
        ...top.map(formatNodeBullet),
        ...relatedEdges.map((e) => describeEdge(e.source, edgeLabel[e.type], e.target)),
      ],
      [...top, ...neighbors],
      top,
    );
  }

  return {
    text: `ไม่พบข้อมูลที่ตรงกับคำถามนี้ใน MEMO Knowledge Graph ของ${name}`,
    bullets: [
      `ลองถามเกี่ยวกับ: ${patient.askExample ?? "Primary concern of Sasha?"}`,
      "หรือเลือกคำถามแนะนำด้านล่าง เช่น สรุปเคส ตัวกระตุ้น ปัจจัยปกป้อง หรือแผนการรักษา",
    ],
    evidence: [],
    sources: [],
    meta: `ค้นจาก MEMO KG ${contentNodes.length} โหนด · ไม่พบข้อมูลที่เกี่ยวข้อง`,
  };
}
