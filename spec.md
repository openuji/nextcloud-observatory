# Nextcloud Observatory — mock and statistics generator

**Implementation specification · 15 December 2026**  
**Repository:** `nextcloud-observatory` (pnpm monorepo).  
**Scope:** Nextcloud Observatory domain, evaluation input mock and reusable statistics generator.  
**Status:** proposed contract, independent of the final journey-mesh output format.

## 1. Objective

Implement the data processing foundation for an experience-oriented accessibility reporting system before the journey-mesh UJG integration refactor is complete. Develop and test the statistics generator against deterministic synthetic evaluation records; subsequently replace the mock source with an adapter for actual journey-mesh artifacts.

The central capability is not another scan report. It is the ability to correlate evidence of a shared accessibility defect across resolved paths, experiences, concrete instances, materialisations, modalities and releases, and to track both the expansion of evaluation coverage and the remediation of individual defects over time.

The project evaluates Nextcloud file-management experiences across three maintained release branches. Nextcloud Observatory owns the definition of its experiences as first-class domain entities; the reusable statistics package consumes those definitions but does not define them. These experiences are not assumed to belong to a single application module. The reporting implementation must not contain Nextcloud-specific evaluation rules, fixed release columns or a dependency on Nextcloud's module hierarchy.

### Deliverables

1. A versioned, validated external reporting input contract.
2. A deterministic mock generator, primary historical fixture and independent edge-case fixtures, with independently specified expected results.
3. An external statistics generator: observation normalization, finding correlation, coverage, metrics, historical comparisons, remediation and evaluation health.
4. A versioned published data contract, with traceable entity records and precomputed aggregates suitable for a later static site generator.
5. Automated tests for the contracts, calculations, correlation, historical behavior and repeatable publication.
6. A documented mapping from available journey-mesh artifacts to the input contract, identifying missing upstream information rather than inventing it.
7. A pnpm monorepo foundation with root-level self-contained jobs, explicit Nextcloud Observatory domain definitions, a reusable `packages/statistics` package and an integration boundary for the future `apps/web` application.

### Out of scope

Implementation of actual Nextcloud deployment and execution (job organization is specified); new UJG semantics; a new resolver or check provider; a production journey-mesh adapter if its final input is not yet available; a site generator, Astro components, design, HTML rendering, runtime client, backend, database, general-purpose metric expression language, automated root-cause analysis or issue creation. No automated accessibility conformance score or claim of complete product coverage.

## 2. Architecture and responsibilities

```text
Deterministic mock records ── fixture reader ──┐
                                               ├── normalized reporting input
journey-mesh run/report artifacts ── adapter ──┘           │
                                                           ▼
Observatory experience definitions ───────────── interpretation / attribution
Method-specific correlation rules ────────────── finding identification
Reviewed finding mappings + issue snapshots ──── remediation tracking
                                                           │
                                                           ▼
                                              metrics + history + health
                                                           │
                                                           ▼
                                             published reporting dataset
                                                           │
                                              (future static site generator)
```

The mock replaces the **source of execution facts**, not the statistics generator. The mock must not supply computed coverage, finding counts, fix status, history aggregates or presentation-ready dashboard values as input. Expected output belongs exclusively in test assertions.

The normalized contract is a small external interpretation of recorded facts, not an alternative execution model or a copy of the complete journey-mesh run schema. The original artifacts remain authoritative and are referenced, not duplicated. Use the existing per-run report where sufficient and the raw run/test records where the report loses required provenance. Neither the core statistics generator nor future rendering code imports journey-mesh types.

The generator owns product-independent calculation and interpretation functions. The Nextcloud Observatory supplies its first-class experience catalogue, explicit scope, subject mappings and issue associations independently of any particular evaluation job. Reviewed correlations, when needed, are supplied as explicit reporting inputs. Check-specific interpretation is reusable across products and must be independent of the resolver that produced the path.

## 3. Terminology and identities

Do not conflate UJG's modeled Journey with the configured journey item executed by journey-mesh. A configured item may select a Scenario or a Journey and a resolver; a test can compose several such items, including setup and multiple touchpoints. One resolver may produce several path proposals within one execution.

| Entity | Identity and meaning |
|---|---|
| Product | Stable namespace for a product or evaluated service. |
| Target/environment | Exact product version or deployment revision if known, optional release line, platform, browser/device, fixture and relevant environment revisions. |
| Model document/revision | Stable document identity and immutable revision/digest; preserve original source document IDs when imports are involved. |
| Topological subject | Stable canonical identity of a modeled state, transition or other relevant graph element. Full IRIs, not short names. |
| Experience | First-class Nextcloud Observatory domain entity with stable ID, label and optional description/product contexts; maps to modeled subjects with optional explicit context qualifications. |
| Configured test | Stable test/config identity; may contain multiple journey items. |
| Journey item | Stable configured item identity, with model/selection reference. Not necessarily one UJG Journey. |
| Resolver | Identity, effective policies, and relevant options/version, when available. |
| Resolved path | A selected ordered sequence of model operations, with proposal identity and source references. |
| Execution | One actual execution of a configured test/input-mode assignment in one run and environment. Not one path or one journey item. |
| Occurrence/operation | Concrete occurrence or operation instance in a path/execution; can reference a shared topological subject. |
| Materialisation | Declared concrete way of exercising an interaction; distinguish selection, attempt and actual use. |
| Check subject | Semantic proposition being verified, e.g. focus returns to the opener after a particular invocation return. |
| Check instance | One planned check in a path, with local operation references. |
| Observation | Result of an individual check instance in an execution, or a method-specific violation occurrence. |
| Finding | Persistent reporting identity of an identifiable observed defect, with one or more correlated manifestations. |
| Issue | External tracker reference, with independently observed status. |

### Identity rules

- Stable subject IDs and local instance IDs serve different purposes. Never use operation sequence numbers, labels, screenshots, proposal display names, occurrence IDs or selectors alone as stable finding or coverage identities.
- Preserve the original IDs even when mapping them to canonical subject IDs. Use explicit aliases for renamed or equivalent model subjects across revisions. Identical short IDs in different documents are not automatically equivalent. A shared full IRI may identify the same imported subject; retain its defining source and reject conflicting definitions.
- Execution IDs must be unique within the reporting source namespace; qualify local journey-mesh run/test/execution IDs where needed. Reingesting the same artifact must not create new executions or observations. Conflicting content under the same immutable identity is an error, not a silent overwrite.
- Distinguish path instances from cross-run reproduction path identities. A source proposal name is provenance, not necessarily a stable unique path ID. A deterministic path signature can be derived from ordered semantic moves, session/touchpoint boundaries and relevant selection/condition context if those facts exist. Do not equate paths just because they have the same endpoints. If reliable cross-run path identity is unavailable, retain local path references and mark cross-run matching unknown. Do not make unique-path counts a required MVP metric.
- Concrete file/member keys and occurrence IDs identify manifestations; they must not inflate topological coverage or split findings by themselves. A materially different concrete context may be significant for comparison or reviewed correlation.
- Method identity, check subject, observation identity, comparison cohort and persistent finding identity are separate. A method revision may invalidate comparability without necessarily creating a new defect.

## 4. Normalized input contract

The following logical schema is normative for required information and relationships, not a requirement to use one physical JSON file. Implement as TypeScript types plus runtime validation at the input boundary. JSON naming is proposed; existing mock v1 may be migrated. Increment the schema version for incompatible changes. Unknown facts must be explicit or absent, never synthesized to appear measured.

### 4.1 Envelope and catalogues

```ts
interface EvaluationInput {
  schemaVersion: number;
  synthetic: boolean;
  product: { id: string; label: string };
  targets: Target[];
  subjects: Subject[];
  experiences: Experience[];
  methods: Method[];
  cycles: EvaluationCycle[];
}
```

Catalogues have stable IDs, human-readable labels and relevant metadata:

- `Target`: ID, product version/deployment revision (if known), optional release line, platform, touchpoint/browser/device configuration and fixture/environment identity. Preserve actual target version separately from intended version if they disagree; never attribute observations to a version not verified by the source.
- `Subject`: canonical ID, graph kind, original graph ID(s), defining source document ID(s). Materialisation IDs and concrete members are not separate interaction subjects solely because they differ. Distinct states and transitions remain distinct; choose which are eligible for the interaction coverage metric (§8).
- `Experience`: stable ID, label, optional contexts and explicit associations to canonical subjects. Associations can qualify by recorded model/session/conditions or operation context if required. A subject may belong to multiple experiences. Avoid path-wide attribution just because the path touches an experience.
- `Method`: stable method ID, version, kind, expected behavior semantics, relevant applicability and comparison requirements. Initial methods are focus restoration and axe rule observations. Preserve source observer identity/version and actual configuration where relevant; mock method revisions must be explicitly synthetic.

The `experiences` catalogue in the normalized envelope is a loaded snapshot of the observatory-owned definitions (including the mapping revision), not a second hand-maintained catalogue. Production and Nextcloud development builds load `observatories/nextcloud/experiences.yaml`; independent unit fixtures may supply their own small catalogues. Keep experience attribution and reporting scope independent of the evaluation job and the resolver. The normalized input may carry source experience references, e.g. Scenario Step provenance, but custom-resolver paths must be attributable without Scenario Steps. A check at a retained sibling checkpoint does not automatically belong to the current Step's experience.

### 4.2 Cycles, runs and execution slots

```ts
interface EvaluationCycle {
  id: string;
  startedAt: string;
  finishedAt?: string;
  plannedSlots: ExecutionSlot[];
  runs: Run[];
}
interface ExecutionSlot {
  id: string;
  testId: string;
  targetId: string;
  inputModeId: string;
  // Planned identity/context, so a missing execution is still attributable.
}
interface Run {
  id: string;
  artifactRef: string;
  startedAt: string;
  finishedAt?: string;
  errors: Diagnostic[];
  executions: Execution[];
}
interface Execution {
  id: string;
  slotId: string;
  testId: string;
  targetId: string;
  inputModeId: string;
  outcome: 'completed' | 'failed' | 'blocked' | 'not-applicable';
  sourceVerdict?: 'passed' | 'failed';
  segments: Segment[];
  checks: PlannedCheck[];
  observations: Observation[];
  diagnostics: Diagnostic[];
}
```

A slot is a scheduled evaluation opportunity, not an observed execution. A slot without an execution record remains missing or not executed, never a successful run. Preserve multiple attempts if retried and associate them to the same slot. For current snapshots, use a documented deterministic effective-attempt selection (explicit final attempt or latest terminal attempt by time with a stable tie break); retain all attempts as evidence. Do not silently hide previous failures or count retries as additional planned coverage. An absent run and an explicitly blocked attempt are distinct. A cycle can contain multiple CI artifacts across targets and times.

Keep actual execution outcome distinct from source test verdict. An observer failure can make a test verdict fail even though all operations completed; a fallback can allow progress after a failed attempt. `completed` means the execution reached its terminal planned endpoint, not that all checks passed or that the experience is accessible.

### 4.3 Segments, paths, operations and attempts

```ts
interface Segment {
  id: string;
  journeyItemId: string;
  model: { documentId: string; revision: string };
  selection?: { kind: 'scenario' | 'journey' | 'other'; id: string };
  resolver: { id: string; version?: string; policies?: Record<string, string> };
  // Retain original segment configuration and modality assignment as provenance.
  paths: Path[];
}
interface Path {
  id: string;
  proposal?: string;
  signature?: string;
  operations: Operation[]; // explicit order, stable within this path
}
interface Operation {
  id: string;
  subjectId: string;
  kind: 'state' | 'interaction' | 'control-flow';
  touchpointId: string;
  occurrenceId?: string;
  concreteContext?: Record<string, unknown>;
  experienceRefs?: string[]; // source attribution, if known
  sourceReferences?: Record<string, string | string[]>;
  inScope: boolean;
  outcome: 'passed' | 'failed' | 'not-executed' | 'unverifiable';
  plannedMaterialisationIds?: string[];
  attempts?: InteractionAttempt[];
  evidence: EvidenceRef[];
}
interface InteractionAttempt {
  id: string;
  modalityId?: string;
  materialisationId?: string;
  inputModeId: string;
  role: 'primary' | 'fallback';
  outcome: 'passed' | 'failed' | 'unverifiable' | 'not-executed';
  evidence: EvidenceRef[];
}
```

Actual modality/materialisation may differ from the configuration. Preserve operation-level and, where needed, gesture/attempt-level facts from execution. An input mode such as `keyboard-only-web-touch-android` is not a modality. Do not classify all segments under the execution's input mode label. Do not claim a declared materialisation was performed when only selection or a partial command trace is available. If absent, retain unknown actual identity and do not infer it from labels.

Scope is operation-context sensitive: the same shared subject may appear during setup and during an evaluated experience. Keep setup in raw execution evidence but exclude out-of-scope occurrences from product coverage/findings. Explicit scope and applicability policy determine whether a check spanning multiple operations is reportable. No arbitrary discard of a product failure just because it happened in a setup operation unless that context is genuinely out of scope.

If a failed primary interaction is followed by a successful fallback, preserve both attempts and the fact that later checks ran under fallback context. Never turn the original failure into a pass or treat the later pass as proof that the original materialisation works. Preserve actual continuation and missing-operation reasons where available.

### 4.4 Checks and observations

A planned check and its measured result must be separate, even where an observer emits them together. Some observations (e.g. axe violations) are runtime-generated and have no individual plan-check ID; they still require provenance and measurement context.

```ts
interface PlannedCheck {
  id: string;             // local check instance ID, qualified by execution/plan
  methodId: string;
  methodVersion: string;
  semanticSubject: SemanticCheckSubject;
  atOperationId: string; // checkpoint actually used for verification
  targetOperationIds: string[];
  applicability: 'applicable' | 'not-applicable' | 'unknown';
  observerId?: string;
}
interface SemanticCheckSubject {
  // Kind-specific structured role references; canonical subject IDs, not operation IDs.
  kind: string;
  roles: Record<string, string>;
  context?: Record<string, string>;
}
interface Observation {
  id: string;
  checkId?: string;
  methodId: string;
  methodVersion: string;
  semanticSubject: SemanticCheckSubject;
  operationIds: string[];
  attemptIds?: string[];
  outcome: 'passed' | 'failed' | 'unverifiable' | 'not-applicable';
  reasonCode?: string;
  message?: string;
  evidence: EvidenceRef[];
}
interface EvidenceRef {
  artifactId: string;
  href: string; // immutable artifact-relative location or approved published URL
  contentType?: string;
  anchor?: string; // operation/check/record or other precise location
}
```

For planned checks, distinguish:

| Verification state | Meaning |
|---|---|
| Passed | Expected behavior was actually verified. |
| Failed | Incorrect product behavior was actually verified. |
| Unverifiable | A verification attempt did not establish product behavior. |
| Not applicable | A known applicability rule excludes this check. |
| Not executed | Check was planned but its required operation was not reached. |
| Missing result | Applicable check was reached, responsible observer did not supply a valid result. |

`Not executed` and `missing result` can be derived from plans, operation evidence and observation absence; they are not fabricated observations. Unknown applicability is not a pass. Duplicate or conflicting observations for the same planned check/attempt must be diagnosed. Do not silently discard legitimate repeated axe violation occurrences.

**Focus restoration:** the semantic roles include the invoking transition and the actual return transition; retain any required invoked entry/source context and the verified target identity. The check is anchored at the post-return checkpoint but attributed to the semantic invocation/return, not solely to the graph state of the checkpoint. A focus verification must distinguish a known different focused element from an unavailable target identity. Record the modalities/materialisations of both relevant actions, not merely the last observed operation.

**axe:** preserve actual rule ID, scan identity, state/operation, affected node identity or available selector/target evidence, result classification and method/version/configuration. Each reported violation-node occurrence is one occurrence if the adapter can enumerate it. Do not count the same node twice because both raw page-state and matched-surface views contain it. If only rule-level totals exist, expose that unit explicitly and do not pretend node-level counts or semantic finding identity are available. `incomplete` is not a verified violation. A successful scan without a violation is only comparable pass evidence for a specific finding if the same relevant target/rule was actually evaluated with equivalent conditions; lack of a violation alone is insufficient.

**Evidence:** the mock may use small synthetic JSON/text evidence artifacts and explicit unavailable media, never fabricated screenshots presented as real. Do not expose credentials, private paths or raw sensitive fixtures in published data.

## 5. Experience attribution

### 5.1 Observatory-owned experience definitions

`observatories/nextcloud/experiences.yaml` is the authoritative authored catalogue of experiences for Nextcloud Observatory. It defines what the observatory considers a meaningful user experience, not a UJG topology, a journey-mesh test or a universal experience taxonomy. The statistics package accepts the catalogue as data and performs validation and attribution; it does not own the definitions. Do not duplicate the catalogue into individual jobs or require a change to `mesh.yaml`. Future integration with mesh configuration is optional and outside this implementation.

Illustrative shape (subject IRIs are examples, not claims about existing UJG documents):

```yaml
experiences:
  - id: browse-files
    label: Browse files and folders
    description: Navigate and inspect available files and folders.
    subjects:
      - urn:journey:nextcloud:file-navigation
  - id: file-actions
    label: Access file actions
    subjects:
      - urn:journey:nextcloud:file-actions
  - id: move-copy
    label: Move and copy files
    subjects:
      - urn:journey:nextcloud:destination-selection
```

A subject association is evaluated against canonical topology and retained semantic context. A Journey or other composite subject reference only expands to its constituent subjects where the model/provenance or an explicit association establishes membership; it is not a wildcard over every operation in a configured journey or path. The exact accepted subject forms and matching rules must be documented and tested. Labels, product contexts and module names do not establish attribution.

### 5.2 Attribution rules

Attribution precedes aggregation. For each in-scope executed subject or observation, derive a set of associated experience IDs by applying product-owned mappings to semantic subjects and relevant context. Existing Scenario/Step references can assist, but neither a Scenario nor a journey item is the exclusive owner of an experience. Resolve custom paths in exactly the same way.

A single path can contribute to several experiences; several paths can contribute to one experience. An observation can legitimately belong to more than one experience. Do not infer that every observation in a path belongs to every experience visited by the path.

An observation that cannot be attributed remains available at product/journey level and produces an attribution diagnostic. It must not be silently discarded or assigned to an invented experience. Preserve mapping revision so historical changes to classifications can be tracked or explicitly reprocessed. A finding's affected experiences are the union of relevant manifestations in the selected scope, not the union of all experiences traversed by its journeys.

## 6. Finding identification and correlation

### 6.1 Principle

A finding is a persistent identity for an observed accessibility defect. A failed check is an observation of that defect, not inherently a separate finding. Correlation must be a first-class processing step before finding statistics are calculated. The semantic grouping is deterministic given sufficient provenance and reviewed rules; it is not proof of a shared underlying code-level cause.

For focus restoration, start with a method-specific candidate correlation signature:

```text
product namespace
+ check kind (semantic expectation)
+ canonical invoking transition
+ canonical returning transition
+ required semantic context, if it distinguishes the expectation
+ relevant actual modality or ordered modality combination
```

Different resolvers, paths, file instances, occurrences, test IDs, model revisions, target releases or materialisations must not automatically generate different findings. Do not omit semantic context where identical edge references lead to meaningfully different expectations. In the first fixture the relevant modality is keyboard. A different modality remains separate by default for this rule unless reviewed evidence justifies a shared defect; never infer modality from `default` or `keyboard-only` labels.

The initial rule for axe must be conservative: rule identity alone does not establish a shared defect. Use a canonical affected UI/semantic subject where known and retain enough element evidence to avoid merging distinct controls. If only raw element selectors/scan identities exist, do not claim cross-path equivalence without a reviewed mapping. Rules for other check kinds may differ; implement ordinary method-specific functions, not a universal fingerprint algorithm.

### 6.2 Candidate keys versus stable finding IDs

A candidate key is a deterministic structured tuple encoded canonically (optionally hashed for compactness). It is not necessarily the permanent finding ID. The reporting layer maintains stable finding identities using deterministic initial IDs and persisted correlation state where required (stable IDs, signatures/aliases, labels and reviewed equivalence or separation). Generated identity state is not a manually authored findings catalogue. Add a version-controlled override input only when reviewed corrections are actually needed; no mandatory `findings.yaml` is introduced. Preserve any non-reconstructable identity state in durable storage and make reviewed decisions reproducible. First discoveries may receive deterministic IDs based on the canonical initial signature; preserve assigned IDs when reviewed mappings or model aliases evolve.

A reviewed merge must retain prior IDs as aliases and reconcile associated issue links/history. A split must explicitly identify which manifestations move to the new finding, preserving lineage; ambiguous records stay unclassified rather than duplicated. No automatic remapping based on a similarity score or ticket URL. Unknown candidate identity should produce an uncorrelated verified failure available for review, not vanish from the report or merge with all other unknowns. Keep uncorrelated failures distinguishable from correlated finding totals.

Input configuration may contain reviewed correlation mappings, but never a preassigned `findingId` on every synthetic observation as a substitute for testing the correlation implementation. The generator must derive candidate keys and apply the same rules as it would for actual artifacts. A finding label can be provided externally; a label is not an identity.

### 6.3 Manifestations and passing evidence

Associate a finding with failed observations and with comparable passing evidence of the same semantic expectation. Retain the observation, target release, experience, journey item, path instance, occurrence/concrete context, resolver, modality, selected/performed materialisation and source evidence. Preserve distinct observations even when they collapse to one finding. Derive affected paths and experiences from those associations; do not make a separate defect record per path.

Example: a Scenario resolves a file settings update; a custom resolver explores invocation returns. Both traverse the same underlying invocation/return pair using keyboard. Different files and alternative keyboard materialisations produce known wrong focus. These failures correlate to one finding. If a separate dialog has the same symptom but different semantic subject, it is a separate candidate finding. If a materialisation variant has a genuinely distinct defect, reviewed split rules can distinguish it.

One ticket may cover several findings and one finding may reference several tickets. Issue association is not evidence that observations are equivalent.

## 7. Historical interpretation and remediation

### 7.1 Comparable evidence

Finding identity is broader than comparability. Two failures can belong to the same finding without their measurements being interchangeable. For each verification preserve a comparison context consisting of the canonical check subject, method/version and configuration, product release line or target track, relevant environment, actual modalities/materialisations, relevant concrete/condition context, and path or precondition information where it affects the expectation. Exact release/version remains a dimension of the observation rather than the finding ID. Comparing patches on a release line is permitted if the remaining relevant context is equivalent. Cross-release comparisons are explicit comparisons, not evidence that an older branch was fixed.

Use a conservative method-specific comparison function that returns comparable, incompatible or unknown, with reasons. Require stable semantic identities, equivalent methods and applicable evidence; model revisions alone neither prove nor disprove equivalence. If a method changes, only recompute from retained evidence when the new method can actually be applied. Never backfill an unmeasured result as zero or pass.

A materialisation change or a path change may preserve finding identity but prevent a verified fix claim. A passing alternative path or fallback is not sufficient to clear a failing primary path. Where a reviewed equivalence permits comparison across paths or concrete members, record that decision. Do not treat all concrete instances or all paths through shared topology as exhaustively evaluated.

### 7.2 Lifecycle

Compute lifecycle from comparable verification evidence, not the latest list of failures alone. Preserve the last known affected variants and their observation times, including variants omitted from later cycles. A variant is a meaningful reproducibility/comparison cohort, not necessarily every individual occurrence or retry. At minimum preserve separately the release/target track, relevant actual modality/materialisation and semantic context; distinguish paths/concrete conditions whenever they cannot be established as equivalent.

| State/event | Required evidence |
|---|---|
| Discovered | First verified failure with no earlier comparable passing evidence. |
| Regression | Verified failure following a comparable pass. |
| Persistent/reproduced | Subsequent verified failure of a previously affected variant. |
| Partial remediation | At least one previously affected variant comparably passes, while another remains affected or unverified. |
| Verified fix | All previously affected variants in the declared scope have comparable passing evidence, with no newer contradictory failure. |
| Unverified | Previously affected variant has no current comparable verification (missing, not reached, retired, incompatible or unknown). |
| Reopened | A comparable failure after a verified fix. |

A finding remains currently reproducible if any in-scope variant has a current verified failure. If none fail but some affected variants lack comparable evidence, it is not verified fixed. Store a per-variant state and evidence; derive the finding-level summary rather than collapsing results early. If repeated comparable observations disagree, preserve the disagreement and do not claim a clean fix. Retired scope remains visible in history; a scope change cannot count as remediation.

Store both first discovery and latest observation times, release-specific status and lifecycle events. Distinguish current-cycle observed findings from unresolved historical findings and from verified fixes. For the initial experience matrix use **distinct current-cycle observed findings**, not a mixture of current and historical unresolved findings. Display unavailable evaluation separately from a zero finding count; detailed evidence must expose partial or missing verification.

### 7.3 Issue integration

Issue data is independent of evaluation artifacts. The observatory-owned `observatories/nextcloud/issues.yaml` associates persistent finding IDs with external issue URLs; allow multiple references in either direction. A separately timestamped snapshot supplies status (`open`, `closed`, `unknown`), optional title, tracker and last observed time. Keep previous snapshots. Missing or stale tracker status does not alter verification status.

For a historical snapshot, select the last issue status observed no later than its explicit reporting as-of timestamp. Do not retroactively attribute today's ticket status to older cycles. For current reporting, allow a publication timestamp later than the evaluation; expose the evaluation and issue timestamps separately. Issue snapshots are read-only inputs for the MVP; actual GitHub API integration can follow using the same contract. No tracker credentials enter published data. Ticket closure is never a verified fix. Keep product issue references separate from evaluation-maintenance references.

## 8. Statistics generator

### 8.1 Principles

Use small deterministic functions and explicit data structures. Do not introduce a generic metric-expression language or a plugin framework for this MVP. Normalize once, correlate once, aggregate by sets of IDs and retain provenance. Reuse the same calculations for product, experience, journey and target scopes. Do not sum scoped distinct counts to obtain product totals.

Each metric definition has a stable ID, version, unit, semantic definition, relevant scope, dependencies and aggregation method. Published values include metric ID/version, cycle, scope, numerator/denominator where applicable, availability state and sufficient references to recover contributing evidence. Where useful, record when the method was introduced and first measured. Missing inputs produce unavailable or partial results rather than guessed totals. New metric definitions may be added later without invalidating existing histories; reprocessing is explicit when the method changes.

### 8.2 Initial metric definitions

| Metric | Definition |
|---|---|
| Evaluated interactions | Cardinality of the set of canonical, in-scope interaction subject IDs for which there is actual execution-attempt evidence in the selected cycle/scope. Do not count state-only checkpoints, control-flow operations, setup, planned-but-unreached steps, or repeated materialisations as additional interactions. A verified failed interaction attempt is still exercised; it is not a successful interaction. If source evidence cannot distinguish an actual attempt from a planned operation, do not claim exercised coverage. |
| Evaluated experiences | Number of distinct experience IDs attributed to at least one such exercised interaction. Not a claim that the experience is comprehensively covered. |
| Execution count | Count of unique actual execution attempts; separately retain planned slots and effective slot outcomes. One composed execution is counted once, even when it contains multiple paths/segments. |
| Execution completion | Number of effective scheduled execution slots whose recorded execution reached its terminal planned endpoint, over the number of planned slots. Report blocked, failed, missing and not-applicable separately. The denominator must be labelled planned slots. If reporting actual completion instead, label the denominator actual executions. Do not mix the two. |
| Keyboard execution outcome | Completion or failure of a configured keyboard evaluation, preserving actual modality assignments and fallbacks. Only call a scope keyboard-only if the relevant required interactions really use keyboard; otherwise report the mixed mode as such. Not a WCAG pass. |
| Focus restoration | Count of passed, failed and unverifiable applicable check observations; numerator = passed, denominator = verified (passed + failed). Separately expose planned, not reached and missing results. When zero checks were verified, the ratio is unavailable, not 0%. |
| axe violation occurrences | Count of distinct recorded verified violation occurrences in the declared unit (§4.4); deduplicate repeated ingestion, not actual repeated scan occurrences. Do not equate occurrences with distinct findings. |
| Distinct observed findings | Cardinality of persistent finding IDs associated with at least one verified failure in the selected scope and cycle. Uncorrelated verified failures are exposed separately until identity is established. |
| Findings with linked tickets | Count of distinct findings in the selected finding population with at least one valid mapped ticket reference, with population size as denominator. Not a count of tickets. |
| Verified fixes | Count of distinct findings meeting the verified-fix transition in the declared comparison scope and interval. Do not count a ticket closure or a removed subject as a fix. |
| Evaluation health | Planned/effective/actual execution counts, blocked/failed/missing slots, missing required check results, unverifiable checks and explicit drift/maintenance diagnostics. Do not infer drift from a product failure or arbitrary DOM changes. |

No overall score, invented severity weighting, accessibility percentage, WCAG compliance percentage, coverage percentage of the entire product, or performance measure not grounded in actual observations. The essential historical chart can use the absolute number of distinct evaluated interactions per cycle from the first two or three cycles. A later modeled/planned coverage denominator is possible only when the relevant eligible population is explicitly known; it must not be extrapolated from the model's incomplete topology.

### 8.3 Aggregation and scoping

A report scope includes product, cycle(s), target(s), optionally experience(s), journey item(s), path(s), actual modality or materialisation. Compute the underlying eligible observation/operation sets first, then aggregate. For a finding shared by two experiences, each experience may display the finding, but the product set contains it once. For a subject exercised in several releases, the product interaction count contains it once; per-release counts remain available independently. When a composed execution is included in several experience scopes, count its ID once within each scope, not once per segment. Document that these scope totals are not additive.

A zero is valid only when the relevant scope has valid evidence for the measurement and the observed count is zero. No execution, no applicable check, missing verification or incomplete publication require different availability states. A partially evaluated scope with zero observed findings must not imply a clean result. Preserve exact counts alongside availability; e.g. two failures in partial data are still two observed failures, not an unavailable count of everything.

Produce the following initial projections without a combinatorial cube: product snapshot, experience-by-target matrix, experience details, journey details, finding details, coverage history and evaluation health. Compute additional groupings later from normalized indexed observations, not from already aggregated dashboard totals. Include the metrics detailed above wherever meaningful for a projection; do not force every metric into every projection.

### 8.4 Determinism and incremental operation

A full generation from the same immutable input, mapping revisions, metric definitions and explicit as-of time must produce identical logical output with stable ordering and IDs. Do not use wall-clock time, random IDs or unspecified filesystem iteration order in calculations. A publication timestamp may be supplied by the caller.

Start with a full generation over the small fixture. Organize processing around immutable artifact/run IDs and cycle summaries so later builds can ingest new runs, update affected finding records and recompute only affected aggregates. An incremental result must match full recomputation from the same inputs. Do not introduce a database, distributed processing or a generic event system in this MVP. Historical data can be chunked by cycle as it grows. If identity mappings or metric definitions change, explicitly invalidate affected history and reprocess retained evidence; preserve existing finding identities or documented aliases. Do not rescan all original artifacts at frontend runtime.

## 9. Mock fixtures

### 9.1 Baseline fixture and compatibility

The existing `generate-mock-evaluations.mjs`, `mock-evaluations.json`, `mock-evaluations-expected.json` and `mock-evaluations-edge-cases.json` are a starting point, not the final contract. The previous generator models 3 experiences, 3 release versions, two main journeys, setup, multiple paths, input modes, 3 cycles and 3 reviewed finding definitions. Its baseline expected values are:

| Metric | Cycle 1 | Cycle 2 | Cycle 3 |
|---|---:|---:|---:|
| Evaluated interactions | 16 | 20 | 24 |
| Evaluated experiences | 2 | 3 | 3 |
| Actual executions | 6 | 12 | 12 |
| Completed executions | 6 | 12 | 12 |
| Distinct observed findings | 2 | 3 | 3 |
| axe violation occurrences (mock unit) | 9 | 12 | 10 |
| Focus restoration passed/verified | Unavailable (0/0) | 1/3 | 2/3 |

Latest snapshot: 2 of 3 findings have linked tickets. Release finding counts are 3, 2, 1 for the synthetic pinned versions 33.0.12, 34.0.7, 35.0.4 respectively. These are fixture values, not verified Nextcloud results or a requirement to use those exact versions in production. The previous experience-by-release matrix is:

| Experience | 33.0.12 | 34.0.7 | 35.0.4 |
|---|---:|---:|---:|
| Browse files and folders | 1 | 1 | 1 |
| Access file actions | 1 | 1 | 0 |
| Move and copy files | 2 | 1 | 0 |

Keep this baseline as a regression fixture where its semantics remain applicable. Its current `evaluationSubjectId` is assigned directly, each mock check represents one result, and expected totals are calculated inside its generator. Those are limitations: it does not yet test derivation of shared focus-check identity from topology, mixed actual modalities, independently specified expectations or all lifecycle behavior. It also labels execution coverage using completed operations; §8 defines exercised coverage explicitly, which agrees for this all-completed baseline but differs on failed attempts. Migrate or replace the fixture rather than weakening the contract to match it. Do not treat its simplified axe checks as proof of actual axe output structure or rule coverage.

### 9.2 Required new correlation fixture

Use a small independent fixture in addition to the baseline. This isolates the most important capability without changing the prior dashboard's numbers. All observations in the following table are synthetic and are individual applicable focus checks. Each row represents a path/materialisation/concrete-context witness with the same invocation and return topology. Use four distinct path witnesses across three exact release tracks; for each witness and release there is one planned check and one result. Preserve source operation references for both edges. Make the actual opener/closer modalities keyboard; materialisation A and B are distinct IDs, not key-name labels. Each path belongs to the shown experience through explicit subject/context attribution.

| Path | Resolver | Concrete instance | Experience | Materialisation | Release 33 | Release 34 | Release 35 |
|---|---|---|---|---|---|---|---|
| P1 | Scenario | Document | Access file actions | A | Fail | Fail | Pass |
| P2 | Scenario | Image | Access file actions | A | Fail | Fail | Pass |
| P3 | Scenario | Document | Inspect file details | B | Fail | Pass | Pass |
| P4 | Custom | Image | Inspect file details | B | Fail | Pass | Pass |

Expected: one finding, 12 verified checks, 6 failures, 6 passes, 4 distinct failing path witnesses over the selected three-release snapshot, 2 affected experiences, 2 affected materialisations, and 2 affected releases. Release-specific pass counts are 0/4, 2/4, 4/4. The finding is currently reproducible on older releases; passing evidence on release 35 does not establish that release 33 or 34 was fixed. If assigned one ticket, linkage is 1/1 regardless of observation count. If a separate topology pair fails, it produces a separate candidate finding even with identical error text. If a different relevant actual modality fails, the initial focus rule treats it as a different candidate unless reviewed mapping says otherwise.

A separate test variation must include the same semantic subject under a Scenario resolver and custom resolver with identical actual materialisation, plus another alternative materialisation. Also include at least one observation attributed to multiple experiences, so the shared finding cannot be recovered simply by grouping on experience or journey ID. At least one path should contain multiple distinct checks, one of which belongs to a different subject. The mock must show that an experience visited earlier in a path does not inherit a later unrelated failure.

### 9.3 Edge-case and lifecycle fixtures

Use small targeted fixtures or variations of the correlation fixture. Each test states the expected result independently of the generator logic.

| Case | Expected assertion |
|---|---|
| Same topology, new concrete file, path, resolver or materialisation reproduces the defect | Same finding identity; observation set grows. Distinct interaction coverage changes only if an additional semantic interaction was exercised. |
| Same check kind/message, different invocation or return edge | Different candidate finding. |
| Same short ID in different source documents | No collision without explicit identity mapping. |
| Renamed canonical subject with reviewed alias | Preserve finding and coverage continuity. |
| Mixed modalities in composed execution | Use actual relevant attempt modalities, not test input-mode label. Count execution once. |
| Fallback after failed primary attempt | Preserve original failure; later passing check does not verify primary materialisation. |
| Setup and evaluated occurrences share subject | Only in-scope occurrences contribute to product metrics. |
| Missing result at reached applicable checkpoint | Evaluation health gap; no fabricated observation/finding/pass. |
| Planned check not reached | Not executed; not a missing observer result. |
| Explicit unverifiable focus identity | No product finding; retain diagnostic and unavailable verification. |
| Applicable check genuinely fails | Verified failure eligible for correlation. |
| Blocked or absent execution | Planned slot remains; no false coverage or clean result. |
| Retry and duplicate ingestion | Attempts remain distinct; duplicates are idempotent; planned slot counted once. |
| Contradictory results for equivalent context | Preserve conflict; no verified fix. |
| Unknown semantic identity or actual modality | Retain uncorrelated failure and diagnostic; do not merge unknowns. |
| New failure under expanded coverage | Discovery, not regression without earlier comparable pass. |
| Comparable prior pass then failure | Regression. |
| One affected variant passes, another fails | Partial remediation / currently reproducible. |
| All affected variants comparably pass on same target track | Verified fix in that declared scope. |
| Previously affected variant omitted or method incompatible | Unverified, not fixed. |
| Previously fixed variant fails again | Reopened. |
| Closed external ticket with current failure | Ticket closed; finding reproducible. |
| Issue snapshot after historical reporting time | Must not affect prior as-of report. |
| Multiple findings linked to one issue, or vice versa | Correct distinct finding linkage counts; ticket associations preserved. |
| No applicable focus checks | Unavailable ratio, not zero percent. |
| axe incomplete result or scan without target evidence | No verified violation or inferred fix. |
| Same axe occurrence appears in two interpreter projections | Count once; preserve references. |
| Partial publication | Counts marked partial; missing target cell not rendered as clean zero. |
| Shuffled input order | Identical canonical output. |

Do not combine independent negative fixtures into the baseline history. Mark all mock records and ticket snapshots synthetic. Use fixed IDs, fixed times, deterministic ordering, small evidence files and no network calls. Prefer hand-authored expected sets/counts or literal assertions, not a second implementation of the same aggregation algorithm generating its own expected output. Tests must verify exact finding IDs/aliases, memberships, denominators, observation evidence, scope and lifecycle, not just totals.

## 10. Published reporting dataset

The generator publishes data, not HTML. Define a versioned consumer contract independent of any specific static site generator. A possible file organization is below; file names are proposed and may be adjusted if the same logical records and access patterns are supported.

```text
report-data/
  index.json                     # schema/revision, product, targets, available cycles, paths
  overview.json                  # current scope, essential metrics, experience matrix, finding refs, health
  metrics.json                   # metric definitions and versions
  experiences/<id>.json          # scoped results, journey/finding refs, history refs
  journeys/<id>.json             # configured item, resolver/path/execution refs
  executions/<id>.json           # actual ordered evidence and checks; local/immutable artifact refs
  findings/<id>.json             # persistent identity, manifestations, passing evidence, lifecycle, issues
  history/coverage.json          # precomputed per-cycle coverage
  history/cycles/<id>.json       # per-cycle summaries and comparison availability
  health.json                    # current evaluation health and maintenance diagnostics
```

The manifest carries the publication revision, schema version, source/mapping/method revision identifiers, synthetic marker, latest evaluation cycle, issue as-of time and links to available records. Include explicit availability and unit labels in metric values, not presentation-specific formatting. Use stable IDs as logical references and safe deterministic file names/encoding for filesystem paths. All references must resolve or explicitly indicate unavailable evidence. Execution records can link immutable original artifacts rather than copying all raw media. Do not assume every CI artifact URL remains public or durable; the publisher must supply stable accessible evidence locations or state that evidence is unavailable.

A finding record includes its persistent ID, title, check kind, semantic correlation information, all relevant observation references, current affected targets, scoped experience and journey/path associations, comparable verification evidence, lifecycle and linked issue snapshots. It must not embed divergent copies of independent source records. Denormalized summaries are generated projections, never independent truth.

For the overview expose current evaluated experience IDs and count, actual execution count, distinct observed finding IDs and count, ticket-linkage numerator/denominator, experience-by-target finding ID sets with coverage/availability, absolute interaction-coverage history, and health. Keep individual check metrics available in detail projections. Future templates may choose different projections and layouts; they must never recalculate finding identity or metric semantics themselves.

Publish a coherent immutable revision first, then update the manifest that points to it. Never expose a manifest referencing half-written files. A later periodic site build can consume a snapshot and load newer published records separately; decisions about static routes, client updates and rendering belong to a future specification.

## 11. journey-mesh integration and possible refactoring

The branch `refactor/ujg-integration` was inspected during the preceding design discussion. The following is an implementation mapping to verify against the eventual pinned commit, not a claim that the current branch already meets every requirement. Prefer joining existing facts in the adapter before expanding upstream contracts.

| Required fact | Existing foundation observed on branch | Action |
|---|---|---|
| Run/test selection and outcomes | Run record v7, selected test IDs, test plans/results, observer outputs | Read raw record; external scheduling manifest supplies planned target/input slots when absent. |
| Semantic operation ID | `graphNodeId`, `sourceDocumentIds` in lowered operation provenance | Extract full IDs and defining sources; external canonical mapping handles aliases. |
| Resolver/proposal provenance | `resolver`, `resolverPolicies`, `proposal` in replay references | Preserve as provenance. Verify proposal boundaries/uniqueness; request explicit stable local path reference only if boundaries cannot be reconstructed. |
| Check semantic roles | `checkProvider`, `targetEdge`, `afterEdge` in compiled check provenance, `PlanCheck.at`/`target` | Join to actual operations and canonical edges; preserve additional semantic context if needed. No persistent finding IDs in journey-mesh. |
| Concrete member/occurrence | `occurrenceId`, concrete provenance in replay | Keep local and semantic identities separate. Current lowering rejects some member-specific execution; mark unsupported rather than invent results. |
| Actual modality/materialisation | Executor command evidence (`modalityId`, `materializationId`, operation/step IDs); plan selection | Join at operation/attempt level. If only planned choice exists, mark actual selection unknown. Verify fallback attempt associations. |
| Fallback and continuation | Run-record v7 and reporter step continuation fields | Preserve original attempt and actual subsequent context. |
| Check ownership and outcome | Plan checks, responsible observer mapping, results keyed by `checkId` and `executionId` | Join and validate; missing results remain missing. |
| Unverifiable vs verified failure | Focus observer currently emits `failed` for both known wrong focus and unknown target evidence | **Priority upstream improvement:** structured verification outcome or machine-readable reason category that distinguishes actual product behavior from insufficient evidence. Avoid brittle message parsing. Until then classify ambiguous results as unverifiable/unknown for product finding generation. |
| Experience attribution | Scenario/Step provenance, graph subject references | External subject/context mapping works for both Scenario and custom resolver. Only request missing deterministic semantic context, not product-specific experience classification in the runner. |
| axe observations and precise evidence | Per-run reports, interpreter outputs and observer evidence | Validate actual unit and target identity; retain raw references where report aggregates are lossy. |
| Historical identity, metrics, issue tracking | Not a per-run execution responsibility | Implement externally. |

Sources inspected in the conversation:

- [Run record types](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/run-record/src/types.ts)
- [Per-run report model](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/reporter/src/model/types.ts)
- [UJG compiler](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/model-ujg/src/compile.ts) and [replay provenance](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/model-ujg/src/planner/replay.ts)
- [Operation/check ID generation](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/model-ujg/src/lowering/refs.ts) and [check collection](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/model-ujg/src/planner/checks.ts)
- [Execution model](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/execution-model/src/index.ts) and [observer contracts](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/core/src/observations.ts)
- [Focus check provider](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/focus/src/provider.ts), [focus observer](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/focus/src/focus-observer.ts) and [invocation resolver](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/packages/focus/src/invocations.ts)
- [Nextcloud example configuration](https://github.com/openuji/journey-mesh/blob/refactor/ujg-integration/examples/nextcloud-filesharing/mesh.yaml)

These are moving branch links, not immutable source pins. Record the exact upstream commit used for real adapter implementation and contract tests. No upstream change is required merely to create the mock or implement the statistics generator. Any future upstream extension must expose deterministic execution/semantic facts, not introduce a dependency on the observatory or its finding model.

## 12. Repository, workspace and data lifecycle

### 12.1 Agreed repository structure

The project repository is named `nextcloud-observatory`. Use one pnpm monorepo. The existing `journey-checks` repository is an architectural reference, not the name of this project and not a requirement to migrate or modify that repository.

```text
nextcloud-observatory/
  apps/
    web/                         # future Nextcloud-specific Astro application
  packages/
    statistics/                  # reusable reporting logic and generator CLI
      src/
        types.ts
        validate.ts
        sources/
          fixture.ts
          journey-mesh.ts        # later artifact adapter; isolated dependency
        attribution.ts
        findings.ts
        verification.ts
        metrics/
          coverage.ts
          execution.ts
          focus.ts
          axe.ts
          definitions.ts
        history.ts
        issues.ts
        health.ts
        generate.ts
        publish.ts
        cli.ts
      test/
        fixtures/
          generate.mjs
          baseline/
          correlation/
          edge-cases/
        contract.test.ts
        correlation.test.ts
        metrics.test.ts
        history.test.ts
        publication.test.ts
      package.json
  jobs/                          # root-level, self-contained evaluation jobs
    nextcloud/
      file-management/
        file-management.mesh.yaml
        ujg/
        deployment/
        fixtures/                # actual job fixtures, not synthetic reporting records
  observatories/
    nextcloud/
      experiences.yaml          # authoritative observatory domain definitions
      issues.yaml               # maintained finding-to-ticket associations
  scripts/                       # job orchestration and publication plumbing
  .github/
    workflows/
  .data/                         # gitignored working data
  .gitignore
  pnpm-workspace.yaml
  pnpm-lock.yaml
  package.json
```

The repository-level boundaries are requirements. The internal file layout of `packages/statistics` and the example job name are illustrative; merge small functions where simpler. Start with one reusable package. Do not introduce separate packages for schemas, storage, findings or the job runner without an actual need. Do not introduce shared `ujg/`, `deployment/` or `fixtures/` directories at observatory level. Everything required to execute a dedicated job, including its mesh, UJG documents, deployment configuration and execution fixtures, belongs inside that job's directory.

The observatory and jobs are separate: an observatory defines experience semantics and consumes results from one or more jobs; it does not own their execution implementation. Do not impose a new generic experience model on journey-mesh. Release variants of a job may use parameterized deployment configuration where supported rather than duplicate equivalent suites. Keep release and pull-request evaluation populations separate.

`apps/web` is reserved for the future static rendering application. This specification neither implements Astro nor mandates its page structure, component APIs or rendering lifecycle. The web application consumes the published dataset from §10. It must not depend on execution infrastructure or recalculate statistics.

### 12.2 pnpm and journey-mesh dependencies

Use a root `pnpm-workspace.yaml`:

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

Commit the root lockfile and pin the package manager. Jobs and observatory definitions are configuration/domain resources, not separate workspace packages by default. The project consumes journey-mesh and required plugins from npm, using the published package names and compatible pinned versions when actual integration is implemented. No nested journey-mesh checkout, Git submodule, `link:./journey-mesh` dependencies or build of journey-mesh source is required. Record the actual engine/plugin versions and available source revision in execution provenance. Do not infer a Git SHA from a version unless verified.

Use the root for execution/orchestration dependencies and `packages/statistics` for its own calculation and validation dependencies. Keep the future journey-mesh artifact adapter isolated from the pure generator; the mock reader and statistics tests must run without loading journey-mesh, Docker or browser executors. The adapter may use a published reader dependency when needed. Do not require installing real evaluation dependencies in the initial mock-only implementation. No additional monorepo orchestration framework is required.

Proposed root scripts, with exact CLI flags left to implementation:

| Command | Purpose |
|---|---|
| `pnpm mock` | Generate deterministic synthetic evaluation inputs under `.data/`. |
| `pnpm stats:mock` | Generate the published dataset from mock inputs and observatory definitions. |
| `pnpm stats` | Generate the published dataset from actual normalized records once available. |
| `pnpm test` | Run workspace tests, including independently specified expected results. |
| `pnpm evaluate` | Future execution of selected jobs using npm-installed journey-mesh. |

Do not make statistics generation implicitly execute jobs. No site build or dev-server command is required in this specification.

### 12.3 Authored inputs versus generated data

Commit code, job configurations, UJG documents, deployment definitions, safe execution fixtures, observatory experience definitions, issue mappings, mock generators, small deterministic test fixtures, literal expected results and any eventual reviewed identity overrides. Do not commit credentials, runtime state, production execution records, accumulated screenshots/videos, generated reports or built websites to the source branch.

A possible working data layout is:

```text
.data/
  mock/                          # generated synthetic inputs, separate namespace
    evaluations/
    reports/
  nextcloud/                     # actual observations, never mixed with mock
    runs/<run-id>/               # authoritative journey-mesh records and evidence
    evaluations/<cycle-id>/     # normalized records and scheduling manifest
    issue-snapshots/             # timestamped independently of evaluation
    correlation-state/           # persisted identity state if required
    reports/                     # generated published dataset (§10)
```

Job-local `out/`, `.runtime/` and `.tmp/` are also ignored. Local development may write run artifacts to the job-local output directory and then collect them into `.data/`. No copying authored job resources into an engine checkout. The generator accepts explicit filesystem input and output locations rather than embedding storage-provider behavior. Keep the synthetic marker, mock and actual records separate throughout. Files used by the future Astro application may be copied from an explicitly selected reporting revision during its build; generated reports are not source-of-truth data.

### 12.4 Production retention and publication (future integration)

Production observations must be durably retained outside the source branch. `.data/` is a working directory, not a retention policy. The final choice of durable storage is not yet fixed. A separate data branch for compact structured records is a reasonable initial option; an external object store is preferable for growing media and immutable artifact archives. A data branch still adds Git object history, so it is not a complete solution for large evidence. Do not require an object store or credentials for the mock MVP.

GitHub Actions artifacts can transport results between jobs and provide short-term diagnostics, but must not be the only historical source because they expire. Keep original execution artifacts or explicitly documented durable evidence references, normalized evaluation revisions, independent issue snapshots and any non-reconstructable finding identity state. Record unavailable evidence explicitly. Reports are derived and regenerable. Storage and publication must preserve privacy, avoid exposing credentials and honor the coherent revision publication rule in §10.

### 12.5 Job orchestration and CI

Retain the useful principles of the [journey-checks workflow](https://github.com/openuji/journey-checks/blob/main/.github/workflows/check.yml) and [job runner](https://github.com/openuji/journey-checks/blob/main/scripts/run-job.sh): discover root-level jobs, run each mesh in place, keep independent execution jobs, and collect results even when checks fail. Unlike that earlier approach, consume pinned npm packages and maintain historical reporting data instead of publishing only the latest per-job verdict.

Initial CI validates contracts, runs fixture-based tests and generates the synthetic published dataset. It requires no live Nextcloud evaluation. Later orchestration can use the following independent stages, not necessarily separate workflow files initially:

1. Plan the evaluation cycle, including all intended target/test/input slots and exact tool versions.
2. Execute selected jobs independently, with release matrix fail-fast disabled. Preserve failures, blocked attempts and missing matrix results explicitly.
3. Collect and durably archive artifacts; normalize observations using the adapter. Persist the scheduling manifest even when a run never produces a record.
4. Generate or regenerate statistics from retained normalized inputs, observatory definitions and issue snapshots. Issue synchronization can occur on its own cadence.
5. Publish the coherent report-data revision for a future static website consumer.

Keep statistics regeneration separate from expensive evaluations, so corrections to attribution, metrics, identity correlation or ticket data do not require new browser runs. The website build/deployment workflow is out of scope. Use explicit timestamps, stable identities and deterministic ordering for repeatability. Do not design a database, storage abstraction framework or general scheduler merely to implement the mock.

## 13. Implementation milestones and acceptance

1. **Workspace, contract and mock:** establish the `nextcloud-observatory` pnpm structure, `packages/statistics`, and authoritative `observatories/nextcloud/experiences.yaml` and `issues.yaml`; define types and validation, migrate baseline, create the independent correlation and edge-case fixtures, and add literal expectations. All IDs, source references and fixture counts are internally consistent.
2. **Attribution and finding correlation:** derive semantic keys from topology rather than preassigned observation finding IDs; verify the many-to-many paths/experiences relationship and reviewable merge/split semantics. Preserve both pass and failure evidence.
3. **Metrics and evaluation health:** compute the initial metric set and correct denominators/availability from records, deduplicate appropriately and distinguish product failures from missing evidence. Baseline values match the agreed expectations or explicitly documented migrations.
4. **Historical comparison and issues:** support discovery, regression, persistence, partial remediation, verified fix, unverified and reopening with comparable evidence. Validate ticket as-of history independent of execution and verified behavior.
5. **Publication:** produce coherent versioned report data with entity references, current projections, coverage history and detail evidence. Validate references, stable ordering, no sensitive data and deterministic regeneration. No site code is part of this milestone.
6. **Adapter readiness:** document source mappings and unresolved gaps; when real artifacts become available, add an adapter fixture contract test using a pinned actual run. Unknown/missing upstream facts remain visible and do not silently become synthetic values.

### Definition of done

- The pnpm workspace has root-level job directories, observatory-owned experience definitions and one reusable statistics package. Mock generation and reporting work independently of npm-installed journey-mesh and the future `apps/web`. Generated data is ignored; synthetic and actual records are separated.
- A single deterministic mock fixture suite exercises all required semantic relationships and lifecycle cases without a running Nextcloud or journey-mesh installation.
- The generator, not the mock or a template, derives every published metric and finding association from validated facts and explicit mappings.
- Shared topology can produce one finding with multiple reproduction paths, experiences and materialisations under both Scenario and custom resolvers; independent defects stay independent.
- Actual modality, attempt and fallback provenance remain available for investigating and comparing manifestations.
- Coverage grows only with new exercised semantic subjects; repeated path execution does not inflate distinct coverage. Finding totals do not double-count shared findings.
- Unverifiable, blocked, missing and retired cases cannot masquerade as passes, zero findings in fully evaluated scope, or verified fixes.
- The output is sufficient for a future experience-first site with overview, experience, journey, execution, finding, history, methodology and health views, without committing to any presentation technology.
- The same generator can consume a second product's fixture without changing metric or correlation code for Nextcloud-specific assumptions. Product-owned mappings and method-specific interpreters are the only expected variation.
- Full and incremental results must agree when incremental processing is introduced; initial full generation is sufficient for MVP acceptance.

**Final boundary:** journey-mesh produces execution facts and semantic provenance; the external reporting pipeline turns these facts into persistent findings, trustworthy statistics and historical reporting data. The Nextcloud Observatory owns its experience domain. The future `apps/web` static site is a separate consumer of that dataset.
