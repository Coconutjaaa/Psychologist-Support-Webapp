# Analysis Tab — Feature Reference

The **Analysis** tab (`src/features/workspace/MemoAnalysis.tsx`, powered by `src/features/workspace/memoHelpers.ts`) appears in a patient's workspace whenever `patient.memoGraph` is present (e.g., Sasha, `src/data/memo_session_6.json`). It provides two explainable clinical views derived directly from the MEMO v3 knowledge graph.

---

## 1. Concern Coverage (`analyzeConcernCoverage`)

Evaluates whether a selected presenting **Concern** has complete clinical coverage across context, symptom manifestations, coping, and agreed action plans.

### 1.1 Concern Selector
- Defaults to the `rank = "primary"` Concern (`conc_1`).
- When a session has multiple Concerns (`primary`, `secondary`, `other`), a dropdown in the panel header lets the clinician switch focus across any Concern (`conc_1`–`conc_3`).

### 1.2 Coverage Count Grid & Derivation Rules
Displays 4 count cards, each labeled with the exact MEMO edge rule used to compute it:

| Card | What it counts | MEMO Edge Rule |
|---|---|---|
| **Context** | Linked `Situation` nodes | `Situation → CONTEXT_OF → Concern` or `Situation → TRIGGERS → Reaction` |
| **Reactions** | Linked `Reaction` nodes | `Concern → MANIFESTS_AS → Reaction` |
| **Coping** | Linked `Coping` nodes | `Coping → MITIGATES → Concern` or `Coping → MITIGATES → Reaction` |
| **Plan** | Accepted `Plan` nodes | `Plan → ADDRESSES → Concern` (`status = "agreed"`) |

### 1.3 Coverage Gap Alert
- Any cell with a count of `0` turns **amber** (`missing`).
- An amber **Coverage gap** banner lists every empty dimension (e.g., `no context recorded`, `no reaction linked`, `no coping recorded`, `no plan agreed`) and explains that these gaps highlight areas to explore or agree on in the next session.

### 1.4 Risk Screening Strip
- Rendered whenever `RiskItem` nodes (`suicide`, `self-harm`, `harm-to-others`, `substance`) exist in the graph.
- Highlights `endorsed` risks in rose and `denied` screenings neutrally (e.g., `substance · denied`).
- Includes an inline note explaining MEMO's rule: `RiskItem` nodes are captured only when risk is explicitly raised by either speaker in the session.

### 1.5 Causal Flow (`What’s happening → Concern → Shows up as`)
A 3-column flow for the focused Concern:
- **What’s happening:** Linked `Situation` cards with temporality chip (`past`, `present`, `anticipated`).
- **Focused Concern:** Full concern text, rank label, and `domain` tags (`anxiety/stress`, `work/school`, `mood`, `self-esteem/identity`, `relationships`, etc.).
- **Shows up as:** Linked `Reaction` cards with channel chip (`physiological`, `emotional`, `behavioral`).

### 1.6 Agreed Plan & What Helped
Two side-by-side cards below the flow:
- **Agreed plan:** `Plan` nodes targeting the focused Concern (`kind` chip such as `goal`, `homework`, `referral`, `follow-up`), noting that only client-accepted plans (`agreed`) are included.
- **What helped:** Combines client-side `Coping` strategies (`MITIGATES`) and clinician `Intervention` moves (`TARGETS`) linked to the Concern or any of its Reactions.

### 1.7 Client Context & Baseline
- Shown below **Agreed plan / What helped** when `ClientFact` nodes are linked to the focused Concern, its Reactions, or its Situations via `ABOUT` (e.g., college public-speaking baseline, family history).

### 1.8 Per-Card Explainability & Traceability (`NodeMeta`)
Every card in **Concern coverage** includes:
- **Provenance pill:** The exact MEMO relation that placed the card there (e.g., `context of · triggers reaction`, `shows up as`, `mitigates concern`, `mitigates reaction`, `targets reaction`, `addresses concern`, `about concern`).
- **`Turn N` button:** Opens `TranscriptModal` scrolled to and highlighting the supporting turn in the session transcript.
- **`KG` button:** Switches to the **Knowledge Graph** tab and selects/scrolls to that node.

---

## 2. Intervention Productivity (`analyzeInterventionProductivity`)

Measures which clinician skills actively moved the client side of the conversation.

### 2.1 Skill Grouping & Counts
Groups all `Intervention` nodes by `props.skill` (`reflection`, `challenge`, `interpretation`, `immediacy`, `self-disclosure`, `information`, `direct guidance`, `unspecified`) and reports:
- **Uses:** Number of clinician moves using that skill.
- **Targets:** Count of outgoing `TARGETS` edges (`Intervention → TARGETS → Concern | Reaction` — what the move aimed at).
- **Elicits:** Count of outgoing `ELICITS` edges (`Intervention → ELICITS → ClientFact | Plan | Coping` — visible client outputs produced).

Rows are sorted by highest `Elicits`, then `Targets`, then `Uses`.

### 2.2 Distribution Bars & Outcome Summary
- Dual horizontal mini-bars compare `Targets` (navy) against `Elicits` (green), scaled to the maximum count across skills.
- Each row prints a plain-language outcome summary:
  - Lists elicited node classes (`Produced: Client fact, Client fact` or `Produced: Plan`), or
  - Explains zero-elicit moves (`Aimed at concern/reaction; no client output elicited` or `Supportive / closing move (no target or client output)`).

### 2.3 Move-Level Inspection
- Each skill row has an **Inspect (N)** toggle (plus a panel-wide **Inspect all moves** button in the header).
- Expanding a skill reveals each individual `Intervention` move under that skill with:
  - Full intervention text
  - Exact **`Targets`** nodes (`Class (“short label”)`)
  - Exact **`Elicits`** nodes (`Class (“short label”)`)
  - **`Turn N`** and **`KG`** jump buttons for direct verification.

---

## 3. Sync with Clinician KG Edits

When a clinician edits a node or deletes a node in the **Knowledge Graph** (`NodeEditModal`), `applyLegacyEditToMemo` and `removeLegacyNodeFromMemo` update `patient.memoGraph` as well so **Concern coverage** and **Intervention productivity** immediately reflect the updated graph.
