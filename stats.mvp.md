# Nextcloud Observatory — first reporting projections

**Implementation task · packages/statistics · mock-backed MVP · revised**

## 1. Goal and scope

Implement the real reporting pipeline needed for three consumers: the experience overview matrix, the findings list and the single finding view. Use synthetic normalized evaluation input initially. Produce versioned JSON, not HTML. This task narrows the broader `./spec.md` to the first implementation slice; its identity, evidence and responsibility rules still apply except where this MVP explicitly defers requirements. This task takes precedence over the broader reference for implementation scope: no finding lifecycle classification, timestamp precision field or dedicated materialisation/comparison-variant abstraction. The attached baseline fixture is a starting point, not the final normalized contract.

Deliver:
- a deterministic mock source (extend the supplied generator), separate observatory experience definitions and mock issue associations/snapshots;
- validated normalized input, observation attribution and finding correlation shared by all three projections;
- a pure, testable generation API and a small CLI that publishes the four logical JSON outputs below;
- independent regression expectations, correlation and negative fixtures, and tests;
- a short README explaining how to generate the dataset from mock input and how the output is interpreted.

Do not implement Astro, components, styles, coverage charts, general metrics dashboards, a generic metric framework, CI publication, persistent production storage, GitHub issue fetching, actual job execution or the real journey-mesh adapter. Do not modify journey-mesh. The user will specify the website separately. Do not start a new package per concern. Any real evidence or metadata that is unavailable remains explicitly unavailable; do not generate fake screenshots or pretend that these are actual Nextcloud defects.

## 2. Repository and ownership

Use the agreed pnpm monorepo `nextcloud-observatory` (do not modify `journey-checks`):

```text
nextcloud-observatory/
  apps/web/                         # reserved; no implementation in this task
  packages/statistics/
    src/                            # small TS modules, one package
    test/fixtures/                  # synthetic data, generator, expected assertions
    package.json
  jobs/                             # root-level, self-contained real evaluation jobs
  observatories/nextcloud/
    experiences.yaml                # authoritative domain entities
    issues.yaml                     # authored associations (mock examples kept separate)
  scripts/                          # orchestration only, if needed
  .data/                            # gitignored working data and generated outputs
  pnpm-workspace.yaml
  pnpm-lock.yaml
  package.json
```

Keep UJG, deployment, execution fixtures and mesh configuration inside dedicated jobs, not observatory-level directories. Do not create real jobs just to test reporting. journey-mesh and plugins will be pinned npm dependencies where required; this mock-backed task must run without them. Statistics is generic; Nextcloud experience meaning and configuration belong to the observatory. The eventual adapter is the only layer that understands journey-mesh artifact shapes. Do not make the mock a copy of its evolving run-record schema.

## 3. Supplied source mock and migration

The accompanying `source-mock/` directory contains the original `generate-mock-evaluations.mjs`, `mock-evaluations.json`, `mock-evaluations-expected.json` and `mock-evaluations-edge-cases.json`. The generator is deterministic and dependency-free (Node). Run it in that directory to regenerate the originals. Preserve an unchanged baseline copy or tests against it. Its JSON has `schemaVersion`, `synthetic`, `productId`, `releases`, `experiences`, `journeys`, `subjects`, `methods`, `findingDefinitions`, `issueSnapshots`, `cycles`. Cycles contain planned execution IDs and execution records; executions contain segments, paths, ordered operations and checks. Each check has a method, evaluation subject, operation reference, optional target operation, result and evidence. A setup subject `s1` is excluded. The initial result counts and matrix below are grounded in the actual supplied fixture.

Limitations to address before considering the task done:

| Current mock | Required extension |
|---|---|
| `subjects[].experienceIds` and inline experience labels | Migrate to authoritative observatory catalogue and explicit semantic subject associations. A legacy reader may translate these for baseline tests only. |
| `findingDefinitions` and `evaluationSubjectId` preassign correlation | Derive check subject from stable semantic roles. Legacy mappings may be used for baseline compatibility/aliases, never as the production correlation algorithm. |
| `F3` is only checked by custom `dialog-paths` resolver | New independent fixture exercising the same defect through scenario and custom resolution. |
| Segment modality `default` or `keyboard`; materialisation on each operation | Record actual attempt modality, materialisation and fallback context, especially invoking and returning actions. `default` is an input-mode label, not a physical modality. Assign explicit synthetic actual modalities when extending the fixture; never infer in a real adapter. |
| Planned IDs only | Planned slots with release, intended journey/scope, expected operations/checks where available, and linkage to actual attempts. Missing records can then be scoped correctly. |
| No check timestamps, empty evidence | Keep actual observation timestamps if provided; otherwise omit them and reference the execution/cycle. Use explicitly named cycle completion timestamps in finding summaries. Include small synthetic JSON/text evidence in the new fixture and mark unavailable media. |
| Outcome `failed` alone | Explicit verified failure vs unverifiable, missing, not executed, not applicable. |

Do not rewrite the baseline to force arbitrary numbers into the new correlation fixture. Keep each fixture independent and synthetic. Preserve the baseline output counts using explicit semantic identities/aliases and equivalent observed facts. F1/F2 in the original fixture use mock axe method IDs (`axe/label@1`, `axe/button-name@1`); these are synthetic method identifiers, not a claim about a real scan.

## 4. Minimal input facts and identities

Use the parent specification's normalized vocabulary; exact internal serialization can be simplified. The following information is mandatory for this slice, or marked unavailable where unknown:

| Record | Information |
|---|---|
| Evaluation scope | product ID, exact release, release track if explicitly known, population (release vs PR), platform/touchpoint, browser/device and fixture revision; synthetic marker |
| Model subject | canonical full IRI or namespace-qualified ID, kind, label, original source IDs/document/revision; explicit aliases for renamed subjects, no short-ID guessing |
| Cycle/slot | stable cycle ID, start/end timestamps, planned slot IDs with target and scope, actual executions |
| Execution | qualified unique ID, slot, test/config ID, environment, tool/model revision, execution outcome |
| Segment | configured journey item ID, touchpoint, resolver ID/policies/selection as available |
| Path | local proposal instance ID, original proposal provenance, ordered operations; optional stable reproduction path identity only where deterministically established |
| Operation/attempt | qualified instance ID, topological subject, occurrence/context, in-scope flag, kind, result, actual modality, optional actual materialisation reference when known, fallback relationship |
| Planned check | qualified check ID, method ID/version, semantic subject roles, checkpoint and target operation IDs, applicability |
| Observation | immutable qualified observation ID, check reference where applicable, method/version, semantic roles, relevant operation/attempt refs, outcome and reason, optional actual observation timestamp, evidence refs |
| Issue | stable finding association, URL, snapshot status and observed time independent of evaluation |

For the fixture, operation and check records can contain their observations inline provided validation and normalization expose the above logical identities. Runtime-generated axe violation observations do not require a fictitious planned per-node check. Record a planned scan/target scope and its actual execution where available. Do not claim a target/rule passed just because a scan produced no violations; require explicit comparable evaluation evidence.

A path instance is qualified by execution, segment and proposal identity. A journey count means distinct configured journey items, not paths, occurrences, tests or modalities. Source-qualified IDs prevent collisions across documents/configs. Where path continuity across runs is needed, derive a signature from ordered canonical semantic moves and relevant session/touchpoint/condition context, not a label or endpoints. If this cannot be established, retain path instances without claiming unique cross-run path counts. Distinguish a concrete member key (file instance) from stable topological identity. Never use execution IDs, operation sequence numbers or labels as persistent finding identities.

## 5. Shared pipeline and calculation rules

One invocation selects a product, population, evaluation cycle and an explicit reporting as-of timestamp. Latest cycle defaults to the latest completed cycle manifest in that population (which may contain failed/blocked/missing slots); do not silently substitute an older successful cycle. Retain all earlier selected-scope evidence for history. Do not mix future observations or issue snapshots into an earlier as-of report. Use exact release IDs as columns; no ambiguous numeric indices. Releases ordered by declared catalogue order; rows ordered by experience definition. Default to the declared desktop web scope, not mixing native evaluations into it implicitly.

### 5.1 Normalize and validate

Build indexed references for executions, segments, paths, operations, attempts, checks and observations. Reject dangling references and conflicts for immutable IDs. Deduplicate identical repeated input by qualified identity. Never deduplicate legitimate repeated observations simply because their messages or subject IDs match. Exclude out-of-scope occurrences (including setup) before product aggregation. Do not drop a valid product failure because the enclosing execution failed or continued via fallback. Preserve unavailable/invalid results as diagnostics, not invented passes or failures.

Distinguish verified `passed`, verified `failed`, `unverifiable`, `not-applicable`, `not-executed` and `missing-result`. The last two can be derived from plan and actual execution evidence; do not fabricate observations. A reached applicable check without a valid result is missing; a check not reached is not executed. Unknown applicability is not a pass. A fallback pass does not erase the failed primary attempt. Only verified product failures generate findings. Unknown semantic identity/modality when required prevents automatic correlation; retain the failure with a diagnostic (do not silently discard or merge it). Mark affected projection availability partial where such gaps exist.

### 5.2 Attribute experiences

Read `observatories/nextcloud/experiences.yaml`; define each experience with stable ID, label and canonical subject references. Match operation/check semantic subject roles and explicitly established membership, not whole journey membership. A composite/Journey reference expands only through known model membership or authored mappings. An observation can belong to more than one experience and a path can traverse several experiences. For focus restoration use the invocation/return roles and their explicit semantic associations, not an arbitrary checkpoint's label. Do not automatically attribute every failure in a path to every experience visited. No duplicated experience taxonomy in the jobs or generator. A simple exact subject-membership mapping suffices for mock; document it and test no accidental attribution. The baseline uses IDs `browse`, `actions`, `move-copy`.

Count an associated journey once per experience if at least one attributable in-scope operation was actually exercised in the selected cycle. Preserve journey IDs. Planned but unexecuted journey IDs, if returned, must be separate. A journey may be counted in several experience rows; these counts are not additive globally.

### 5.3 Correlate findings (before all projections)

Produce a single observation-to-finding association and a single finding catalogue. Use method-specific canonical candidate keys with explicit roles, not whole path hashes. For MVP implement two small correlation functions:

- **Focus restoration:** product namespace + check kind/semantic requirement + canonical invoking transition + canonical return transition + relevant actual modality context. Preserve invoked entry/source context where needed to disambiguate genuinely different obligations. Keep both invoking and return actual modalities and any available materialisation references as evidence; if they differ, use the relevant role-qualified modality pair rather than a guessed segment label. Do not use the concrete file, path, resolver, check instance ID, release or materialisation alone to split a candidate. Unknown relevant modality is not a wildcard.
- **axe:** product namespace + rule/check kind + stable affected semantic control/target identity, with relevant disambiguating semantic context. Use the same candidate across modalities if the rule/target is modality-independent, as F1/F2 are in the baseline. Preserve actual modality in every manifestation. Do not correlate by rule ID alone or by selector/message similarity; where no stable target identity is established, retain uncorrelated evidence. Preserve scan/node occurrence identity and avoid double counting multiple interpreter views of the same violation.

Same topology and same requirement support automatic semantic correlation, not proof of an identical implementation root cause. Permit reviewed canonical identity/alias corrections without adding a general rules engine. Do not introduce mandatory `findings.yaml`. Use a stable deterministic candidate key (e.g. canonical JSON of typed roles, hashed into a URL-safe ID) and optional explicit persistent ID alias; never allocate IDs by encounter order. Document algorithm/version. Legacy IDs F1/F2/F3 may be retained by explicit fixture aliases or used as readable names in assertions. New findings must be generated from failures even when no predeclared definition exists. Titles should be produced from method and semantic subject labels or reviewed title metadata; title is never identity. Method revision is comparison metadata and does not by itself split a finding. Do not require a generic engine for all observers.

Attach passing/unavailable verification evidence for the same semantic candidate without creating a finding from a pass alone. Retain the original observation, execution, path and relevant attempt references. Global counts use a set of finding IDs; experience counts use that same set restricted to attributed observations. A finding with 10 manifestations is still one finding.

### 5.4 Verification evidence and issues

Retain passing and failing observations for each semantic check subject across cycles. Group them by exact release and cycle, retaining the underlying path, operation, modality, environment, method and any actual materialisation references. Include planned checks with missing or not-executed results when their semantic subject is known. Keep contradictory results visible. Do not equate absence of a failure with a pass.

Finding identity and measurement comparability are different. A shared finding can have manifestations under different execution conditions. A pass for one context does not establish that a previous failure in another context has been resolved. Preserve the facts needed for future comparisons, including explicitly recorded release track, method/config version, environment, conditions and actual interaction details. Do not implement comparison-variant entities, persistent variant keys, equivalence rules or a historical lifecycle classifier in this MVP. No inferred regression, verified fix, reopening or partial-remediation flags are required. No aggregate finding status is published. Current affected releases and the per-release verification results are sufficient.

Materialisation is an execution detail: retain the actual reference when supplied, without introducing a separate materialisation entity, materialisation-based aggregation or mandatory alternative materialisations in the fixture. A different materialisation alone does not create another finding. Missing materialisation data alone must not block semantic correlation if the relevant check identity and modality are established.

Issue status: read maintained finding-to-URL associations and mock snapshots, take latest snapshot per URL at/before issue-as-of time. A finding may have zero or several tickets; an issue may link multiple findings. If no snapshot, status unknown. Ticket closure does not change observation results or affected releases. No live API needed; do not commit mock issue URLs as real associations.

## 6. Projection A — experience overview (`experiences.json`)

Purpose: provide the complete table without any calculation in the web app. Rows represent all defined experiences (including unavailable); columns exact selected releases. Each cell has the distinct finding IDs with verified failure attributed to that experience and release in the selected cycle. Count equals length. `availability` describes evaluation completeness, independently of count. Include a diagnostic/reason when not fully evaluated. A partial cell with known failures exposes a lower bound, not a complete clean count; a partial zero is not a clean zero. `not-evaluated` has `findingCount: null` and an empty ID set, not 0. For the mock, `evaluated` requires that the intended scoped slots/operations and applicable checks or scan scopes are present and reached with usable verification; `partial` when there is usable evaluation/failure evidence but a scoped slot, expected operation or verification gap; `not-evaluated` when no usable verification in the intended scoped scope (include not planned/no applicable checks reason). Do not assume complete coverage merely from a completed execution. Only judge against explicitly planned scope, not the whole product. If scope expectations are unavailable, conservatively mark partial/not evaluated. A fully evaluated zero means no verified failure observed in that scope, not WCAG conformance.

Illustrative JSON for one row of the baseline (aliases F2/F3 shown):

```json
{
  "experienceId": "move-copy",
  "label": "Move and copy files",
  "journeyIds": ["B"],
  "journeyCount": 1,
  "releases": {
    "33.0.12": {"availability": "evaluated", "findingIds": ["F2", "F3"], "findingCount": 2},
    "34.0.7": {"availability": "evaluated", "findingIds": ["F2"], "findingCount": 1},
    "35.0.4": {"availability": "evaluated", "findingIds": [], "findingCount": 0}
  }
}
```

Output envelope: schema version, publication revision, cycle ID, `releaseIds: string[]`, `experiences: ExperienceRow[]`. `journeyCount` and `findingCount` are generated convenience fields and must equal distinct ID set lengths. Do not add independent per-cell scoring. A cell finding ID must resolve to the finding list/detail in the same revision.

## 7. Projection B — findings list (`findings/index.json`)

Purpose: one row per distinct known finding as of the selected cycle, with current evidence summary. Include historical findings that are not currently observed so tickets and history do not disappear; the overview matrix only counts current verified failures. Sort deterministically (findings with current verified failures first, then others, stable ID as tie-breaker). No global finding status or lifecycle flags. List and detail must use the same summary object, not recompute it separately.

```ts
interface FindingSummary {
  id: string;
  title: string;
  methodId: string;
  affectedReleases: string[]; // verified failure in selected cycle, not all historical releases
  experienceIds: string[];    // historical known association; current failure scope separately
  journeyIds: string[];       // historical known association; current failure scope separately
  currentExperienceIds: string[];
  currentJourneyIds: string[];
  failureObservationCount: number; // unique verified failures in selected cycle, not lifetime
  firstFailureCycleFinishedAt: string;
  lastFailureCycleFinishedAt: string; // latest cycle containing a verified failure
  lastEvaluatedCycleFinishedAt: string; // latest cycle containing an actual verification result (including unverifiable)
  issues: IssueSummary[];
  detailHref: string;         // relative dataset path, not website route
}
interface IssueSummary {
  url: string;
  status: 'open' | 'closed' | 'unknown';
  observedAt: string | null;
}
```

All three summary timestamps are completion timestamps of the corresponding evaluation cycles, not individual check times. Compute them from the cycles containing actual correlated results, not merely planned checks; the first and last failure dates require verified failures. Keep actual observation timestamps in detail records only when provided and retain cycle/execution references. Do not synthesize observation timestamps or use a precision enum. `affectedReleases` and current experience/journey fields refer only to verified failures in selected cycle. Historical association fields are explicit and may include paths or releases without a current failure. The list envelope contains schema version, publication revision, cycle ID and `findings: FindingSummary[]`. An uncorrelated verified failure remains available via diagnostics (not falsely counted as a canonical finding); ensure the list manifest flags incompleteness. Use actual qualified observation IDs for deduplication.

## 8. Projection C — single finding (`findings/<id>.json`)

Purpose: expose all evidence needed to understand, reproduce and verify the defect without rerunning aggregation. A finding is not one journey, path, error message or external ticket. The record includes:

| Field | Contents |
|---|---|
| `summary` | exactly the corresponding FindingSummary from list |
| `semanticSubject` | canonical method/check roles and correlation key/version, relevant modality context, source refs |
| `expectedBehavior` | method/subject definition, never fabricated from observed failure |
| `observations` | all correlated actual results through selected cycle: unique ID, cycle, release, journey, execution, segment/path IDs, relevant operation/attempt refs, outcome/reason, method version, actual modality, optional materialisation reference, concrete context, evidence refs, actual observation timestamp if available |
| `reproductionPaths` | each path instance containing a verified failure; ordered operations and relevant actual gestures, optional materialisation references and attempts, checkpoint/target/return markers, resolver and source identity, associated observation IDs, explicit current vs historical occurrence; use refs or embed minimal trace in this slice |
| `verification` | per exact release in selected cycle: passed/failed/unverifiable actual observation IDs, planned not-executed/missing refs and applicability; each reference retains its execution context |
| `history` | ordered per-cycle/per-release verification results using the same structure as `verification`; no lifecycle transitions or inferred fixes |
| `issues` | summary issue refs plus available history of snapshots, as-of bounded |

Each reproduction path retains all relevant failure observations rather than selecting a single representative and dropping the others. If many failures occur in one path instance, include that path once with several observation refs. Use ordered operation trace up to the check and enough surrounding context to reproduce; retain the full path ref. For passing checks, retain path/operation provenance too (a verification path need not be a failing reproduction path). Path/observation IDs must resolve inside the record or via an explicit immutable artifact ref; website must not need raw journey-mesh types to render. Use available synthetic JSON/text evidence with stable relative paths, content type and precise operation/check anchor. Mark media/evidence unavailable if absent. Do not fabricate observed focus target or actual gestures from labels.

Verification records expose the actual outcome categories (`passed`, `failed`, `unverifiable`) and planned checks without usable results (`not-executed`, `missing-result`, `not-applicable` where known). Keep outcome ID sets separately per release; counts, if emitted, equal the respective distinct ID set lengths. Empty sets must not be interpreted as a pass. Preserve multiple paths/contexts through their observation references, without a separate variant abstraction or a release-wide verdict. For the baseline F3, latest verified outcomes are failure on 33.0.12 and passes on 34.0.7 and 35.0.4. The closed example ticket does not alter those results. Earlier baseline F2 on 35 changes a materialisation of `a1`; retain this detail where provided but do not infer a fix from a zero failure count or a later pass. A website can render this evidence directly without deciding whether a finding is fixed.

## 9. Publication contract

```text
.data/reports/nextcloud/
  index.json
  experiences.json
  findings/index.json
  findings/<safe-id>.json         # one per known finding
  evidence/...                   # only if fixture references published synthetic evidence
```

`index.json`: schema version, publication revision, product ID, synthetic marker, selected population/scope, exact release IDs, cycle ID and completion time, issue-as-of timestamp, source/mapping/method revision identifiers, relative paths to the two lists, diagnostics/incompleteness. Include only logical paths required now. The other envelopes carry matching schema/revision/cycle identifiers; each finding detail links to its summary ID. Use stable safe filenames. Keep all references valid and deterministic; if evidence cannot be published, explicitly mark unavailable. Emit a coherent complete snapshot to a temp directory and replace/promote it only after validation; do not expose mixed revisions. For local MVP a staged directory and final manifest suffices; no remote storage implementation. Generated files ignored by Git; commit authored definitions and test fixtures/expected values. `generate` accepts local inputs and returns projections; `publish` writes them. No network, system clock or random ID use for mock generation. Sort canonical sets and use explicit timestamps. Re-running and shuffling the input should produce identical semantic output (preserve ordered traces; don't sort operations by ID instead of sequence).

## 10. Required tests and fixtures

### 10.1 Baseline regression (original fixture)

Use the latest cycle `cycle-3`, finished 2026-12-14T09:00:00Z, desktop web, three releases. These expected values are literal assertions, not a second invocation of the implementation under test. F1/F2/F3 denote the legacy aliases for the three canonical findings.

| Experience | Distinct journey IDs | 33.0.12 | 34.0.7 | 35.0.4 |
|---|---|---|---|---|
| browse | A | F1 | F1 | F1 |
| actions | A, B | F2 | F2 | empty |
| move-copy | B | F2, F3 | F2 | empty |

All baseline cells are evaluated within the synthetic planned scope. Confirm 3 experiences, 2 distinct non-setup journeys, 3 global distinct current findings and 11 unique failure observations (F1=6, F2=4, F3=1). F1 affects all 3 releases, F2 affects 33/34, F3 affects 33 only. F2 occurs in two experiences and two configured journeys, not two findings. F1 has open example issue 101, F2 unlinked, F3 closed example issue 102; 2 distinct findings linked. F3 verification history: cycle-1 not evaluated on all three, cycle-2 fail/fail/pass, cycle-3 fail/pass/pass in release order. Historical baseline failure observations: F3=2 in cycle-2 and 1 in cycle-3. A list summary must not sum historical failures into latest counts. Check all detail refs and exact matching list summaries.

### 10.2 New correlation fixture (independent, hand-expected)

Construct a small fixed-time fixture for the same semantic focus-restoration subject on four paths: scenario document settings, scenario image settings, sidebar route, custom invocation resolver. Use keyboard modality, distinct concrete instances and at least two experience associations. All refer to the same canonical invocation and return transitions, and retain actual check/operation provenance. Test 3 exact releases with one check per path/release. Use this explicit result matrix (synthetic):

| Path | Resolver | 33.0.12 | 34.0.7 | 35.0.4 |
|---|---|---|---|---|
| Document settings | scenario | fail | fail | pass |
| Image settings | scenario | fail | fail | pass |
| Sidebar settings | scenario | fail | pass | pass |
| Invocation exploration | custom | fail | pass | pass |

Expect one finding, six failure observations and six passes, affected releases 33/34, six failing path instances, two resolver strategies and two experiences. The passing observations on 35 are not reproduction failures. A stable cross-run path count is optional and is not required by this fixture. Use one keyboard materialisation wherever suitable or omit materialisation references where unavailable. Different materialisations within a modality are supported but not required; do not construct A/B variants just for reporting. If the fixture contains actual alternative materialisation references, they must remain attached to their execution evidence without splitting this finding or introducing another metric.

Add a subsequent cycle changing a previously failed check to pass while others fail. Assert the exact results, affected releases and unchanged finding identity; do not calculate partial remediation or a lifecycle status. Add negative cases independently: same check kind with different invocation/return semantic obligation => separate finding; same topology but independently relevant different modality => separate candidate where focus modality matters; same rule on different semantic control => separate axe candidate. For each, use literal expected memberships and counts. Demonstrate a new canonical failure with no finding definition, and no new finding when adding another scenario/custom path for an existing semantic defect. Include one legitimate duplicate-looking failure with a distinct observation ID and one repeated ingestion of identical input to test both directions of deduplication.

### 10.3 Edge cases and historical evidence

Extend supplied `mock-evaluations-edge-cases.json` or create smaller independent fixtures. It already contains a blocked B/default/33, missing focus result B/keyboard/34, unverifiable focus B/keyboard/35, absent A/default/35 and failed A/default/34 followed by unexecuted operations. Preserve their meaning; add explicit planned scope. Assert affected cells are partial/unavailable, never falsely evaluated clean zero; missing/unverifiable results never create a product finding. Test not-applicable vs not executed, setup exclusion, operation-level mixed modality, fallback failure then alternative pass, unknown semantic identity and conflicting immutable IDs, observation duplicated through two projections, cross-document short-ID collision, explicit alias continuity, and shuffled input. Test a new failure, subsequent passing evidence, mixed evidence, no current verification of a previously failing subject, later repeated failure, closed issue while failure persists, unknown/future issue snapshots, and no prior cycle beyond as-of. Assert factual observation membership, counts, affected releases and dates, not lifecycle classifications. Preserve differing execution contexts and optional materialisation refs without inferring fixes from them. Mark synthetic evidence clearly and validate reference resolution. Keep negative fixtures out of the baseline history.

## 11. Implementation sequence and done criteria

1. Inspect source mock and parent spec; define smallest typed input/output and normalize baseline. Establish experience and issue configs as separate inputs. Pin workspace tooling, no journey-mesh install required.
2. Extend the mock for topology, actual modalities, execution context, scope and evidence. Add independent correlation fixture and fixed expected assertions.
3. Implement validation, observation indexing, attribution and method-specific correlation; verify shared finding identity across paths and experiences before writing projections.
4. Implement verification/history and issue snapshot selection, then one shared summary builder and three projections. Generate manifest and publish local JSON.
5. Add CLI and tests. Example scripts (names may be adapted): `pnpm mock`, `pnpm stats:mock`, `pnpm test`. README includes exact commands and paths. Running `pnpm stats:mock` must not execute a browser or contact any service.

Done when the three projections can be consumed without recalculating metrics, all references/IDs and counts agree across files, baseline and correlation assertions pass, missing evidence is not reported as a pass or clean zero, no finding lifecycle status or time precision is generated, publication is deterministic, and no generated production data or website implementation is committed. Record any deviations from the contract and why. If journey-mesh cannot deterministically supply a fact, document the gap in the adapter/refactoring notes rather than inventing it; actual adapter and journey-mesh changes remain separate tasks.
