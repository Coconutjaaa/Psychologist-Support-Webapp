# Work log — `wiring-and-adding-analysis-feature`

Branch off `main`. Goal: wire the MEMO v3 pipeline KG into the web app and add an analysis feature, using the existing KG viewer as the base.

## Inputs

- `../ONTOLOGY_REFERENCE.md` — MEMO v3 ontology: Session/Stage scaffold + 8 content classes (Concern, Reaction, Situation, Coping, ClientFact, Intervention, Plan, RiskItem), 11 edge types, required attachments.
- `../pipeline_v5_6_KG.json` — one-session KG (session_1, "Sasha") produced by the pipeline. 12 nodes, 15 edges.
- `../6.csv` — matching transcript: `Utterance, Sub topic, ID (6_<turn>), Type (T/P), Dialogue_Act, Emotion`.
- Reference UI (for ideas only): `github.com/Petchdy/Therapeutic_Session_KG_Extraction/tree/Min` → `frontend/` — borrowed the "Concern review" flow pattern (Situation → Concern → Reaction + agreed plan + what-helped).

## Design decisions

1. **Legacy KG viewer stays the base.** Don't replace the 4-column Thai KG card. Instead, convert MEMO data into the existing `KgNode[]`/`KgEdge[]` shape so Sasha renders in the same component as the other patients.
2. **MEMO data lives alongside legacy data.** `Patient` grew an optional `memoGraph?: MemoGraph`. When present, the workspace shows an extra **Analysis** tab; the KG tab is unchanged.
3. **English copy for the new MEMO surfaces.** Thai stays for legacy screens; new strings in the Analysis tab are English.
4. **No multi-session.** One MEMO JSON = one Session = Sasha. Fields the UI expects but aren't in the JSON (e.g. transcript `mm:ss`) fall back to `Turn N` / N/A.
5. **Bundle the data at build time.** `src/data/memo_session_6.json` + `memo_session_6.csv` are imported via Vite (`?raw` for the CSV) — no fetch, no public/ path, no GitHub Pages base-path concerns.

## MEMO → legacy KG mapping

| MEMO class | Column (0..3) | Legacy `NodeType` | Tone |
|---|---|---|---|
| Situation | 0 (Events) | เหตุการณ์ | lavender |
| Concern, ClientFact | 1 (Inner) | ความคิด | amber |
| Reaction · physiological | 2 (Response) | อาการ | coral |
| Reaction · emotional | 2 | อารมณ์ | rose |
| Reaction · behavioral | 2 | พฤติกรรม | sky |
| Coping | 2 | ปัจจัยปกป้อง | mint |
| Intervention, Plan | 3 (Consequences) | ปัจจัยปกป้อง | mint |
| RiskItem | 3 | อาการ | coral |

Edge labels are the English edge name (`shows up as`, `targets`, `elicits`, `addresses`, `context of`, `mitigates`, `triggers`, `leads to`, `about`). Structural `HAS_STAGE` / `DISCUSSES` edges are dropped.

Node card fields:
- `label` = first sentence of `props.text`, truncated to ~60 chars.
- `category` = `<Class> · <primary chip>` where the chip is rank / channel / temporality / kind / skill / `type · status` (RiskItem).
- `quote` = transcript line at the first `evidenceTurns[i]` (wrapped in quotes) or the raw `props.text`.
- `time` = `Turn N` (we don't have mm:ss).

## Analysis tab

Two panels (reuses existing `.panel` / `.panel-head` / `.panel-body` style):

1. **Concern coverage** — for the picked Concern (defaults to the `rank=primary` one):
   - 4-cell count grid: Context / Reactions / Coping / Plan. Cells with 0 turn amber.
   - Amber "Missing: …" flag listing every empty cell.
   - Horizontal flow: *What's happening* (Situations via CONTEXT_OF) → **Concern** (text + domain tags) → *Shows up as* (Reactions via MANIFESTS_AS).
   - Side cards: **Agreed plan** (Plans ADDRESSES Concern) and **What helped** (Copings MITIGATES + Interventions TARGETS Concern/Reactions).
   - Concern picker when >1 concern exists.
2. **Intervention productivity** — group `Intervention` nodes by `props.skill`, count outgoing `TARGETS` vs `ELICITS` edges, show as a table with two mini-bars + the list of node classes each skill produced.

Skipped (per request): Hill-stage balance (exploration/insight/action split).

## Files touched

New:
- `src/data/memo_session_6.json`, `src/data/memo_session_6.csv` — demo-curated MEMO v3 graph grounded in `6.csv` (23 nodes: 1 Session, 3 Stages, 19 content nodes across all 8 content classes including `RiskItem`; 49 edges).
- `src/features/workspace/memoHelpers.ts` — pure MEMO types, labels, CSV parser, `memoToLegacy`, `memoTranscriptLines`, `memoSessionSummary`, Analysis helpers, and `applyLegacyEditToMemo` / `removeLegacyNodeFromMemo`
- `src/features/workspace/memoKg.ts` — Vite-bundled `demoMemoGraph` loader + re-exports from `memoHelpers.ts`
- `src/features/workspace/MemoAnalysis.tsx` — the Analysis tab (Concern coverage + RiskItem strip if present + Intervention productivity + `Turn N` / `KG` jump links)
- `src/features/workspace/memo.test.ts` — unit tests for CSV parsing, legacy conversion, dynamic stage height, session summaries, Analysis helpers, edit sync, and MEMO RAG

Edited:
- `src/types.ts` — `Patient.memoGraph?: MemoGraph` and `KgGraph.memoGraph?: MemoGraph`
- `src/api/mock/seed.ts` — added patient `sasha` (คุณซาช่า, HN-240061). `nodes` / `edges` come from `memoToLegacy(demoMemoGraph, 1)`; `memoGraph` is attached; a `summary` is written so the 4 summary cards render above the KG card.
- `src/api/mock/transcripts.ts`, `src/api/mock/summaries.ts`, `src/api/mock/index.ts` — wired Sasha's 54-turn transcript (`Turn 0`–`Turn 53`), generated SessionSummary, fallback for any `patient.memoGraph`, and synced `saveNode`/`removeNode` back into `memoGraph`.
- `src/api/mock/rag.ts` — added `askMemoKg` for English & Thai queries against MEMO nodes/edges/turns.
- `src/features/workspace/graphLayout.ts`, `KnowledgeGraph.tsx`, `NodeEditModal.tsx` — added `stageHeightFor` and dynamic row options so columns with >3 nodes (e.g. `cf_1` at row 3) are not clipped or uneditable.
- `src/features/workspace/PatientWorkspace.tsx` — if `patient.memoGraph`, the tab list gains **Analysis** between "Knowledge Graph" and "บันทึก", and passes `onCite` / `onOpenTranscript` to `MemoAnalysis`.
- `src/index.css` — Analysis styles (`.memo-*`), `white-space: nowrap` on `.transcript-time`, and inline link / risk chip styles.
- `package.json` — added `"test": "node --test src/features/workspace/memo.test.ts"`.

Removed:
- Earlier `src/features/workspace/MemoGraph.tsx` (a bespoke class-lane SVG viewer) — replaced by the conversion path through the legacy viewer.

## Known gaps / follow-ups

- **No multi-session merge** yet (explicit non-goal for this round).
- **Browser verification** — Chrome DevTools remote debugging was not active in this environment (`DevToolsActivePort` missing), so visual layout was not manually checked in a browser.

## Checks

- `npm test` ✅ (6/6 passing via `node --test src/features/workspace/memo.test.ts`)
- `npm run typecheck` ✅
- `npm run build` ✅ (CSS 61.20 kB / JS 452.87 kB)

## How to point this at a different pipeline file

1. Drop the new JSON + CSV into `src/data/`.
2. Update the two imports at the top of `src/features/workspace/memoKg.ts`.
3. The CSV must match `Utterance, …, ID (<session>_<turn>), Type (T/P), …` columns or tweak `parseCsv` in the same file.
