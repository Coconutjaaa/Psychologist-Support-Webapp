import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { NVL } from "@neo4j-nvl/base";
import { InteractiveNvlWrapper } from "@neo4j-nvl/react";
import Icon from "../../components/Icon";
import {
  analyzeConcernCoverage,
  analyzeInterventionProductivity,
  byFirstTurn,
  classLabel,
  concernVisibleEdgeCount,
  domainLabel,
  edgeLabel,
  nodeChip,
  nodeText,
  rankLabel,
  shortLabel,
  skillLabel,
  type MemoGraph,
  type MemoNode,
} from "./memoKg";

// "Analysis" tab — two explainable views derived from the MEMO graph:
//   1) Concern coverage: Situation → Concern → Reaction + agreed Plan + "what helped" + Client context + Risk screening.
//   2) Intervention productivity: clinician skills grouped by `skill`, with move-level TARGETS/ELICITS provenance.

type NavProps = {
  onCite?: (nodeId: string) => void;
  onOpenTranscript?: (session: number, nodeId?: string) => void;
};

export default function MemoAnalysis({
  graph,
  onCite,
  onOpenTranscript,
}: { graph: MemoGraph } & NavProps) {
  const concerns = graph.nodes.filter((n) => n.class === "Concern");
  const primary = concerns.find((n) => (n.props as { rank?: string }).rank === "primary") ?? concerns[0];
  const [focusId, setFocusId] = useState(primary?.id ?? "");
  const risks = useMemo(
    () => graph.nodes.filter((n) => n.class === "RiskItem").sort(byFirstTurn),
    [graph],
  );
  return (
    <div className="tab-body memo-analysis">
      <ConcernCoverage
        graph={graph}
        focusId={focusId}
        onFocus={setFocusId}
        risks={risks}
        onCite={onCite}
        onOpenTranscript={onOpenTranscript}
      />
      <InterventionProductivity graph={graph} onCite={onCite} onOpenTranscript={onOpenTranscript} />
    </div>
  );
}

const nodeColorByClass: Record<MemoNode["class"], string> = {
  Session: "#6cad83", Stage: "#dc90e0", Concern: "#a985a6", Reaction: "#5aa9d8",
  Situation: "#22b95b", Coping: "#5cc3a6", ClientFact: "#f5a3ae", Intervention: "#adc723",
  Plan: "#f27d48", RiskItem: "#dd5662",
};
const selectedConcernColor = "#71556f";

function NodeMeta({ node, reason, onCite, onOpenTranscript }: { node: MemoNode; reason?: string } & NavProps) {
  const firstTurn = [...(node.evidenceTurns ?? [])].filter(Number.isFinite).sort((a, b) => a - b)[0];
  if (!reason && typeof firstTurn !== "number" && !onCite) return null;
  return (
    <span className="memo-node-actions">
      {reason && <span className="memo-reason-pill">{reason}</span>}
      {typeof firstTurn === "number" && (
        onOpenTranscript ? (
          <button
            type="button"
            className="memo-inline-link"
            title={`Jump to Turn ${firstTurn} in session transcript`}
            onClick={() => onOpenTranscript(1, node.id)}
          >
            Turn {firstTurn}
          </button>
        ) : (
          <span className="memo-turn-badge">Turn {firstTurn}</span>
        )
      )}
      {onCite && (
        <button
          type="button"
          className="memo-inline-link"
          title="Highlight this node in the Knowledge Graph"
          onClick={() => onCite(node.id)}
        >
          KG
        </button>
      )}
    </span>
  );
}

function ConcernCoverage({
  graph,
  focusId,
  onFocus,
  risks,
  onCite,
  onOpenTranscript,
}: {
  graph: MemoGraph;
  focusId: string;
  onFocus: (id: string) => void;
  risks: MemoNode[];
} & NavProps) {
  const { concerns, focus, situations, reactions, plans, copings, interventions, clientFacts, reasons, cells, missing } = useMemo(
    () => analyzeConcernCoverage(graph, focusId),
    [graph, focusId],
  );

  if (!focus) {
    return (
      <section className="panel">
        <div className="panel-head"><h2>Concern coverage</h2></div>
        <div className="panel-body"><p className="muted-text">No concern found in this graph.</p></div>
      </section>
    );
  }

  const rank = (focus.props as { rank?: string }).rank;
  const domains = (focus.props as { domain?: string[] }).domain ?? [];
  const rankedConcerns = [...concerns].sort((a, b) =>
    concernVisibleEdgeCount(graph, b.id) - concernVisibleEdgeCount(graph, a.id) || byFirstTurn(a, b),
  );
  const concernRank = rankedConcerns.findIndex((n) => n.id === focus.id) + 1;

  return (
    <section className="panel memo-panel">
      <div className="panel-head">
        <h2>Concern coverage · {rankLabel[rank ?? "other"] ?? "concern"}</h2>
        {concerns.length > 1 && (
          <label className="memo-focus-picker">
            <span>Concern · ranked by visible KG links</span>
            <select value={focus.id} onChange={(e) => onFocus(e.target.value)}>
              {rankedConcerns.map((c, i) => {
                const r = (c.props as { rank?: string }).rank;
                return (
                  <option key={c.id} value={c.id}>
                    {`#${i + 1} · ${concernVisibleEdgeCount(graph, c.id)} links · ${rankLabel[r ?? "other"] ?? "other"} · ${nodeText(c).slice(0, 56)}`}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        <span className="memo-rank-badge" title="Direct links to visible graph nodes; Session and Stage nodes are excluded">
          KG rank {concernRank}/{concerns.length} · {concernVisibleEdgeCount(graph, focus.id)} links
        </span>
      </div>
      <div className="panel-body">
        <ConcernGraph graph={graph} concern={focus} onCite={onCite} onOpenTranscript={onOpenTranscript} />
        <p className="muted-text memo-explainer">
          Checks whether the selected concern has complete clinical coverage across its{" "}
          <strong>Context</strong> (Situations), <strong>Reactions</strong> (physiological / emotional / behavioral),{" "}
          <strong>Coping</strong> strategies, and an <strong>Agreed plan</strong>. Empty cells highlight follow-up gaps.
        </p>

        <div className="memo-coverage">
          {cells.map((c) => (
            <div key={c.label} className={`memo-count ${c.count === 0 ? "missing" : ""}`} title={c.rule}>
              <div className="memo-count-top">
                <strong>{c.count}</strong>
                <small>{c.label}</small>
              </div>
              <span className="memo-count-rule">{c.rule}</span>
            </div>
          ))}
        </div>

        {missing.length > 0 && (
          <p className="memo-flag">
            <Icon name="info" size={14} />
            <span>
              <strong>Coverage gap:</strong> {missing.map((m) => m.empty).join(" · ")} — consider exploring or agreeing on these in the next session.
            </span>
          </p>
        )}

        {risks.length > 0 && (
          <div className="memo-risks">
            <small title="MEMO emits a RiskItem only when risk is explicitly raised by either speaker.">
              Risk screening:
            </small>
            {risks.map((r) => {
              const endorsed = (r.props as { status?: string }).status === "endorsed";
              return (
                <span key={r.id} className={`memo-risk-chip ${endorsed ? "endorsed" : ""}`}>
                  <span>{nodeChip(r) ?? nodeText(r)}</span>
                  <NodeMeta node={r} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                </span>
              );
            })}
            <span className="memo-risk-note">Captured only when explicitly raised in session</span>
          </div>
        )}

        <div className="memo-flow">
          <div className="memo-flow-col">
            <small>What’s happening</small>
            {situations.length === 0 ? (
              <p className="muted-text">No situation linked via {edgeLabel.CONTEXT_OF} or {edgeLabel.TRIGGERS}.</p>
            ) : (
              <ul>
                {situations.map((n) => (
                  <li key={n.id}>
                    {nodeChip(n) && <em>{nodeChip(n)}</em>}
                    <span>{nodeText(n)}</span>
                    <NodeMeta node={n} reason={reasons[n.id]} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <span className="memo-flow-arrow" aria-hidden>→</span>
          <div className="memo-flow-col focus">
            <small>{rankLabel[rank ?? "other"] ?? "Concern"} concern</small>
            <p className="memo-focus-text">{nodeText(focus)}</p>
            <div className="memo-focus-foot">
              {domains.length > 0 && (
                <div className="memo-domains">
                  {domains.map((d) => <span key={d} className="memo-tag">{domainLabel[d] ?? d}</span>)}
                </div>
              )}
              <NodeMeta node={focus} onCite={onCite} onOpenTranscript={onOpenTranscript} />
            </div>
          </div>
          <span className="memo-flow-arrow" aria-hidden>→</span>
          <div className="memo-flow-col">
            <small>Shows up as</small>
            {reactions.length === 0 ? (
              <p className="muted-text">No reaction linked via {edgeLabel.MANIFESTS_AS}.</p>
            ) : (
              <ul>
                {reactions.map((n) => (
                  <li key={n.id}>
                    {nodeChip(n) && <em>{nodeChip(n)}</em>}
                    <span>{nodeText(n)}</span>
                    <NodeMeta node={n} reason={edgeLabel.MANIFESTS_AS} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="memo-side">
          <div>
            <div className="memo-side-head">
              <h3>Agreed plan</h3>
              <small>{plans.length} · client-accepted only</small>
            </div>
            {plans.length === 0 ? (
              <p className="muted-text">No plan agreed with the client for this concern.</p>
            ) : (
              <ul className="memo-list">
                {plans.map((p) => (
                  <li key={p.id}>
                    <em>{nodeChip(p) ?? "plan"} · agreed</em>
                    <span>{nodeText(p)}</span>
                    <NodeMeta node={p} reason={reasons[p.id]} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div className="memo-side-head">
              <h3>What helped</h3>
              <small>{copings.length + interventions.length} · coping &amp; clinician moves</small>
            </div>
            {copings.length + interventions.length === 0 ? (
              <p className="muted-text">No coping or intervention linked to this concern or its reactions.</p>
            ) : (
              <ul className="memo-list">
                {copings.map((n) => (
                  <li key={n.id}>
                    <em>coping</em>
                    <span>{nodeText(n)}</span>
                    <NodeMeta node={n} reason={reasons[n.id]} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                  </li>
                ))}
                {interventions.map((n) => (
                  <li key={n.id}>
                    <em>{classLabel.Intervention.toLowerCase()} · {nodeChip(n) ?? ""}</em>
                    <span>{nodeText(n)}</span>
                    <NodeMeta node={n} reason={reasons[n.id]} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {clientFacts.length > 0 && (
          <div className="memo-context-box">
            <div className="memo-side-head">
              <h3>Client context &amp; baseline</h3>
              <small>{clientFacts.length} · linked via {edgeLabel.ABOUT}</small>
            </div>
            <ul className="memo-list memo-context-grid">
              {clientFacts.map((cf) => (
                <li key={cf.id}>
                  <em>{classLabel.ClientFact}</em>
                  <span>{nodeText(cf)}</span>
                  <NodeMeta node={cf} reason={reasons[cf.id]} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function ConcernGraph({ graph, concern, onCite, onOpenTranscript }: { graph: MemoGraph; concern: MemoNode } & NavProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedNodeId, setSelectedNodeId] = useState(concern.id);
  const nvlRef = useRef<NVL | null>(null);
  useEffect(() => {
    setExpanded({});
    setSelectedNodeId(concern.id);
  }, [concern.id]);
  const { nodes, rels } = useMemo(() => {
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const visible = new Set<string>([concern.id]);
    const adjacent = (id: string) => graph.edges.flatMap((edge) => {
      if (edge.source === id) return [edge.target];
      if (edge.target === id) return [edge.source];
      return [];
    });
    const addNeighbors = (id: string) => {
      if (!visible.has(id)) return false;
      let changed = false;
      for (const nextId of adjacent(id)) {
        if (visible.has(nextId)) continue;
        const neighbor = byId.get(nextId);
        if (!neighbor || neighbor.class === "Session" || neighbor.class === "Stage") continue;
        visible.add(nextId);
        changed = true;
      }
      return changed;
    };
    addNeighbors(concern.id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of Object.keys(expanded)) {
        if (expanded[id] && id !== concern.id && addNeighbors(id)) changed = true;
      }
    }
    const shownNodes = graph.nodes.filter((node) => visible.has(node.id) && node.class !== "Session" && node.class !== "Stage");
    const shownEdges = graph.edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target));
    return {
      nodes: shownNodes.map((node) => ({
        id: node.id,
        caption: `${classLabel[node.class]} · ${shortLabel(node)}`,
        color: node.id === concern.id ? selectedConcernColor : nodeColorByClass[node.class],
        size: node.id === concern.id ? 30 : 23,
        selected: node.id === selectedNodeId,
      })),
      rels: shownEdges.map((edge, index) => ({
        id: `memo-edge-${index}-${edge.source}-${edge.target}`,
        from: edge.source,
        to: edge.target,
        type: edge.type,
        caption: edgeLabel[edge.type],
        color: "#9aabb4",
      })),
    };
  }, [graph, concern, expanded, selectedNodeId]);

  const toggle = (nodeId: string) => setExpanded((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId) ?? concern;
  const mouseEventCallbacks = useMemo(() => ({
    onNodeClick: (node: { id: string }) => setSelectedNodeId(node.id),
    onNodeDoubleClick: (node: { id: string }) => {
      if (node.id !== concern.id) toggle(node.id);
    },
    onPan: true,
    onZoomAndPan: true,
    onDrag: true,
  }), [concern.id, selectedNodeId]);

  return (
    <div className="memo-graph-layout">
      <section className="memo-graph-box" aria-label="Knowledge graph around the selected concern">
        <div className="memo-graph-heading">
          <div><h3>Knowledge graph links</h3><span>Click a node for details. Double-click to expand or collapse its connections.</span></div>
          <div className="memo-graph-controls">
            <button type="button" className="memo-inline-link" onClick={() => nvlRef.current?.fit(nodes.map((node) => node.id))}>Fit graph</button>
            <button type="button" className="memo-inline-link" onClick={() => onCite?.(concern.id)} disabled={!onCite}>Open concern in KG</button>
          </div>
        </div>
        {nodes.length === 1 && <p className="memo-graph-empty">No visible links for this concern. Its only connection is to a Session or Stage node, which is hidden here.</p>}
        <InteractiveNvlWrapper
          ref={nvlRef}
          className="memo-nvl-graph"
          nodes={nodes}
          rels={rels}
          mouseEventCallbacks={mouseEventCallbacks}
          nvlOptions={{
            layout: "hierarchical",
            disableWebWorkers: true,
            layoutOptions: { direction: "down", packing: "stack" },
            renderer: "canvas",
            initialZoom: 0.8,
            disableTelemetry: true,
            styling: { defaultNodeColor: "#6f9fa8", defaultRelationshipColor: "#9aabb4", selectedBorderColor: "#176b77" },
          }}
        />
        <div className="memo-graph-legend"><span>{nodes.length} nodes</span><span>{rels.length} links shown</span><span>Knowledge graph layout</span></div>
      </section>
      <aside className="memo-graph-aside" aria-label="Selected node properties and node color legend">
        <section className="memo-node-details">
          <div className="memo-aside-heading"><span className="memo-node-swatch" style={{ background: selectedNode.id === concern.id ? selectedConcernColor : nodeColorByClass[selectedNode.class] }} />
            <div><h3>{classLabel[selectedNode.class]}</h3><small>{selectedNode.id}</small></div>
          </div>
          {nodeChip(selectedNode) && <span className="memo-node-chip">{nodeChip(selectedNode)}</span>}
          <dl className="memo-property-list">
            {Object.entries(selectedNode.props).map(([key, value]) => (
              <div key={key}><dt>{key}</dt><dd>{formatNodeProperty(value)}</dd></div>
            ))}
            <div><dt>evidenceTurns</dt><dd>{selectedNode.evidenceTurns.length ? selectedNode.evidenceTurns.map((turn) => `Turn ${turn}`).join(", ") : "None recorded"}</dd></div>
          </dl>
          <NodeMeta node={selectedNode} onCite={onCite} onOpenTranscript={onOpenTranscript} />
        </section>
        <section className="memo-color-legend">
          <h3>Node colors</h3>
          <ul>{(Object.keys(classLabel) as MemoNode["class"][]).filter((nodeClass) => nodeClass !== "Session" && nodeClass !== "Stage").map((nodeClass) => (
            <li key={nodeClass}><span className="memo-node-swatch" style={{ background: nodeColorByClass[nodeClass] }} />{classLabel[nodeClass]}</li>
          ))}</ul>
          <p>The selected concern is shown in a darker shade.</p>
        </section>
      </aside>
    </div>
  );
}

function formatNodeProperty(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? item : JSON.stringify(item)).join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

// --- Intervention productivity --------------------------------------------

function InterventionProductivity({ graph, onCite, onOpenTranscript }: { graph: MemoGraph } & NavProps) {
  const data = useMemo(() => analyzeInterventionProductivity(graph), [graph]);
  const [expandedSkills, setExpandedSkills] = useState<Record<string, boolean>>({});
  const max = Math.max(1, ...data.map((d) => Math.max(d.targets, d.elicits)));

  const anyExpanded = data.some((d) => expandedSkills[d.skill]);
  const toggleAll = () => {
    const next = !anyExpanded;
    setExpandedSkills(Object.fromEntries(data.map((d) => [d.skill, next])));
  };
  const toggleSkill = (skill: string) =>
    setExpandedSkills((prev) => ({ ...prev, [skill]: !prev[skill] }));

  return (
    <section className="panel memo-panel">
      <div className="panel-head">
        <h2>Intervention productivity</h2>
        {data.length > 0 && (
          <button type="button" className="memo-inline-link" onClick={toggleAll}>
            {anyExpanded ? "Hide move details" : "Inspect all moves"}
          </button>
        )}
      </div>
      <div className="panel-body">
        <p className="muted-text memo-explainer">
          Groups clinician moves by skill and compares <strong>Targets</strong> ({edgeLabel.TARGETS} — what the move aimed at) against{" "}
          <strong>Elicits</strong> ({edgeLabel.ELICITS} — visible client outputs like a Coping strategy, Client fact, or agreed Plan). Expand any skill to trace the exact turn and outcome.
        </p>
        {data.length === 0 ? (
          <p className="muted-text">No interventions recorded.</p>
        ) : (
          <table className="memo-table">
            <thead>
              <tr><th>Skill</th><th>Uses</th><th>Targets</th><th>Elicits</th><th>Distribution &amp; Outcomes</th></tr>
            </thead>
            <tbody>
              {data.map((d) => {
                const open = Boolean(expandedSkills[d.skill]);
                return (
                  <Fragment key={d.skill}>
                    <tr>
                      <td>
                        <div className="memo-skill-cell">
                          <strong>{skillLabel[d.skill] ?? d.skill}</strong>
                          <button
                            type="button"
                            className="memo-skill-toggle"
                            aria-expanded={open}
                            onClick={() => toggleSkill(d.skill)}
                          >
                            {open ? "Hide moves" : `Inspect (${d.moves.length})`}
                          </button>
                        </div>
                      </td>
                      <td>{d.count}</td>
                      <td>{d.targets}</td>
                      <td>{d.elicits}</td>
                      <td>
                        <div className="memo-bars">
                          <span className="bar targets" style={{ width: d.targets ? `${(d.targets / max) * 100}%` : "0%" }} />
                          <span className="bar elicits" style={{ width: d.elicits ? `${(d.elicits / max) * 100}%` : "0%" }} />
                        </div>
                        <small className="memo-elicited">
                          {d.elicited.length > 0
                            ? `Produced: ${d.elicited.map((n) => classLabel[n.class]).join(", ")}`
                            : d.targets > 0
                              ? "Aimed at concern/reaction; no client output elicited"
                              : "Supportive / closing move (no target or client output)"}
                        </small>
                      </td>
                    </tr>
                    {open && (
                      <tr className="memo-move-row">
                        <td colSpan={5}>
                          <ul className="memo-move-list">
                            {d.moves.map(({ node, targets, elicits }) => (
                              <li key={node.id}>
                                <div className="memo-move-head">
                                  <span>{nodeText(node)}</span>
                                  <NodeMeta node={node} onCite={onCite} onOpenTranscript={onOpenTranscript} />
                                </div>
                                <div className="memo-move-links">
                                  <span>
                                    <strong>Targets:</strong>{" "}
                                    {targets.length
                                      ? targets.map((t) => `${classLabel[t.class]} (“${shortLabel(t)}”)`).join("; ")
                                      : "none"}
                                  </span>
                                  <span>
                                    <strong>Elicits:</strong>{" "}
                                    {elicits.length
                                      ? elicits.map((e) => `${classLabel[e.class]} (“${shortLabel(e)}”)`).join("; ")
                                      : "none"}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
        <div className="memo-legend">
          <span><i className="swatch targets" /> Targets (aimed at)</span>
          <span><i className="swatch elicits" /> Elicits (client output produced)</span>
        </div>
      </div>
    </section>
  );
}
