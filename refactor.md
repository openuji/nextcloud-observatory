# Refactoring task — View-first statistics generation

## 1. Objective

Replace the current statistics architecture with a small, readable, view-oriented data generator for Nextcloud Observatory.

There are exactly three views to support:

1. Experience overview: a table of distinct findings per experience and release.
2. Findings list.
3. Individual finding: a map of finding view data, keyed by a stable, URL-safe slug.

The deliverable is **three JSON files**, ready to be consumed as data by the Vue rendering layer. Statistics does not own Vue components, routing, rendering, Storybook, visual fixtures, or tests.

The central design rule is that each view generator starts from the same raw input independently. It must not depend on the result of another view, nor on shared, precomputed reporting state. Repeated calculation is acceptable. Optimize for comprehension rather than performance until there is an actual performance problem.

This task supersedes the earlier shared-pipeline architecture and its implementation-specific requirements. Retain the established reporting semantics where they serve the three views, but do not retain legacy architecture, types, schemas, or output envelopes solely for compatibility. The user intends to revert/replace the previous approach; do not perform a destructive Git reset or rewrite history. Work on the available checkout and replace obsolete implementation code deliberately.

## 2. Scope and non-goals

In scope:

- Three independent, pure view generators, each in a single entry file under `src/views/`.
- A minimal entry point and filesystem output shell.
- A small raw-input contract using established evaluation vocabulary.
- Small, reusable pure domain functions only where they are actually needed.
- A short README describing the input, vocabulary, the three entry points and how to generate output.

Out of scope:

- No tests: do not create or port test suites, test helpers, regression harnesses or snapshots. Do not make a test suite a delivery requirement for this task.
- No fixtures: do not create mock generators, mock datasets, synthetic example suites, fixture folders, Storybook stories or fixture pipelines in statistics. The input is supplied to the generator from outside the package.
- No rendering work, web-app modifications, Storybook integration or component generation. The owner will do these separately in `apps/web`.
- No new execution engine, scheduling system, ingestion service, database, cache, persistent intermediate state, generic reporting engine or plugin framework.
- No journey-mesh changes or production run-record ingestion in this task. The upstream check-result contract, including alignment of axe, is separate work.
- No dedicated axe reporting domain, per-finding JSON files, manifest, publication revision, evidence copying, reporting envelopes, global scores or new reporting metrics.

Remove obsolete statistics-only machinery from the replacement implementation rather than leave a second pipeline running alongside it. Retire obsolete package-local tests and fixture wiring if necessary to remove the old implementation; do not delete externally supplied raw data, authored experience/issue definitions, or rendering-layer tests and fixtures. Do not rewrite unrelated repository code.

## 3. Target architecture

```mermaid
flowchart TD
  R[Raw evaluation records] --> E[views/experiences.ts]
  R --> L[views/findings.ts]
  R --> D[views/finding.ts]
  C[Experience definitions] --> E
  C --> L
  C --> D
  I[Issue links and snapshots] --> L
  I --> D
  E --> EJ[experiences.json]
  L --> LJ[findings.json]
  D --> DJ[finding.json]
```

No arrows between the view generators. Each arrow from raw data means an independent calculation, not a reference to a globally prepared dataset.

Suggested minimal layout:

```text
packages/statistics/
  src/
    views/
      experiences.ts
      findings.ts
      finding.ts
    generate.ts
    types.ts          # only shared input/output types if useful
    cli.ts            # only if needed for existing invocation / file I/O
    ...               # small pure shared domain functions, when justified
  README.md
  package.json
  tsconfig.json
```

Do not create a directory for each conceptual layer. Do not split a view into a directory of builders, services and selectors. `views/experiences.ts` must be the place to begin understanding the table; similarly for the other two. Extract shared rules only when they genuinely simplify the view files. Local loops and Maps are fine when clearer than nested collection callbacks.

## 4. Public entry point and output

The orchestration entry point should be no more complicated than this (names are illustrative, the dependency shape is mandatory):

```ts
export function generate(raw: RawEvaluationData, report: ReportSelection) {
  return {
    experiences: generateExperiences(raw, report),
    findings: generateFindings(raw, report),
    finding: generateFindingDetails(raw, report),
  };
}
```

Each function may be called separately with the original input and report selection. `generate.ts` does not select rounds, normalize domain facts, derive gaps, correlate findings, or assemble any reporting context. It does not import a shared processing pipeline. Do not pass one view's output into another view.

The I/O shell reads supplied raw data and authored definitions, invokes the functions and writes exactly:

```text
.data/views/experiences.json
.data/views/findings.json
.data/views/finding.json
```

The chosen output directory follows the previous discussion; allow an explicit destination if the existing CLI naturally supports it. Keep generated output gitignored. Do not write a fourth report JSON, manifest, or `findings/<slug>.json`. `finding.json` is the slug-keyed object itself. No HTML, images or screenshots are generated by statistics. Existing evidence may be referenced by its original stable reference; do not fabricate or copy artifacts.

A common JSON parse or input shape validation at the I/O boundary is fine. It is not a shared computed reporting state. View functions must not mutate inputs. All derived collections are local to the individual invocation and discarded after it returns. No module-level cache or shared prepared data.

## 5. Vocabulary and raw data

Use the existing domain concepts, with expressive names. Do not invent a second vocabulary for the same facts.

| Term              | Meaning                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| Evaluation round  | One reporting batch of evaluations across selected releases, with start/completion time. Formerly cycle. |
| Planned execution | One intended run of a configured test for a release and input mode. Formerly slot.                       |
| Execution         | One actual run/attempt of a planned execution; retries are distinct executions.                          |
| Segment           | A configured journey within an execution.                                                                |
| Path              | A resolved route through the journey, retaining its provenance.                                          |
| Operation         | An occurrence of a modeled state, transition or other executable step.                                   |
| Check             | A verification obligation, with a stable kind and its relevant modeled subjects/checkpoint.              |
| Check result      | The actual reported outcome of a check in an execution.                                                  |
| Finding subject   | The stable semantic identity of the evaluated behavior, independently of a result.                       |
| Finding           | A finding subject for which at least one valid failure has been observed in the selected history.        |
| Experience        | An authored Nextcloud reporting category associated with canonical modeled subjects.                     |
| Issue             | An external ticket linked to a finding. Its status is independent of evaluation results.                 |
| Missing evidence  | A planned obligation without a usable result; never a fabricated pass or failure.                        |

Use `EvaluationRound`, `PlannedExecution`, `FindingSubject`, and `CheckResult` rather than `Cycle`, `Slot`, `SemanticCandidate`, and redundant observation/verification synonyms. If the raw source uses other names, translate at its boundary only where necessary. Use established journey-mesh terms for execution, segment, operation, check, resolver and materialisation. Avoid renaming these.

### 5.1 What raw input means

Raw data here means the original supplied evaluation facts, not a previously prepared report, finding catalogue or report-specific index. It can be a plain, minimally normalized input object from a future adapter; this task need not implement that adapter. It must not be a new generic reporting schema that anticipates all possible observers.

Retain from the existing evaluation model only the information the views actually need:

- Product/release identities and declared release order, evaluation rounds with scope/population and dates.
- Planned executions and planned checks, with explicit applicability/knownness when available; actual executions, operations and check results, with source references and actual modalities where relevant.
- Canonical modeled subject identifiers and labels, reviewed aliases where needed; experience definitions mapping canonical subject IDs to experiences.
- Original evidence and reproduction references, resolver/policy provenance, optional materialisation evidence.
- Optional linked issue associations and timestamped status snapshots.

The shape may reuse existing data fields and types where appropriate. A sketch of the conceptual input is:

```ts
type RawEvaluationData = {
  productId: string;
  releases: readonly Release[];
  evaluationRounds: readonly EvaluationRound[];
  subjects: readonly ModelSubject[];
  experiences: readonly Experience[];
  issues?: readonly IssueAssociation[];
  issueSnapshots?: readonly IssueSnapshot[];
};
```

This is not a demand to create seven new type hierarchies. Reuse existing types or narrow them to actual consumers. Keep stable IDs, ordering and references to original evidence. Do not duplicate every raw field onto each derived record.

### 5.2 A common check abstraction, not separate observer domains

Statistics consumes check-level evidence in a common shape irrespective of which observer produced it. A check kind identifies the behavioral expectation. A result refers to that check or supplies an equivalent stable evaluated obligation from the source. Check kinds are opaque source-owned identifiers, not a new local enum of accessibility techniques.

For example, focus restoration uses the journey-mesh kind `urn:openuji:check:focus-restore`. Its identity concerns the invoking/returning modeled transitions and their actual modalities. The display label, expected behavior, tool version and optional WCAG references are not additional identities.

Do not retain a parallel `Method` catalogue, redundant `requirement`, synthetic method IDs, generic role/context dictionaries without a concrete use, or a separate axe scan/rule/node reporting pipeline. The upstream work to represent axe as check-level evidence is explicitly deferred. Do not guess its future contract or implement a second axe interpreter in statistics. A future adapter must supply a check kind (or stable rule-level obligation identity), a stable semantic target and actual result evidence before those results can be counted as findings. A scan that completed is not proof that a particular control passed. Unresolved target evidence stays unresolved, not a fabricated finding.

If current input cannot be represented without an axe-specific branch, document that source limitation and leave the unsupported part uncounted/incomplete rather than invent a new domain. The common check input should already work with source-aligned focus checks and should not require knowledge of axe or any runtime observer implementation.

A small `CheckResult` shape could contain its result/execution/check identifiers, outcome, references and the relevant subject information. The actual field names should match the retained input contract and be documented. One result per plan check per execution is the current journey-mesh contract; retries remain separate executions. Do not silently overwrite conflicting duplicate evidence. Do not interpret unstructured failure messages as reliable defect classifications. Until upstream distinguishes genuine failures from unverifiable errors, only unambiguously supported product failures can enter finding correlation.

### 5.3 Selection and identity (common rules, no shared state)

All views use the same explicit report selection: selected product, population/scope, as-of timestamp and optional selected completed round. Select the most recent completed matching round by default; history includes matching rounds up to the selected round and never future evidence. Ticket snapshots are selected independently as of the requested issue cutoff (not after report cutoff). No wall clock reads inside the view generators. Preserve the authored release order.

It is reasonable to share a pure `selectEvaluationRounds(raw, selection)` and small pure subject-resolution/identity helpers, called independently from each view. No common mandatory preparation stage that derives every possible reporting fact.

A finding subject describes the semantic obligation, not the execution. For focus restoration, for example:

```ts
{
  productId: "nextcloud",
  checkKind: "urn:openuji:check:focus-restore",
  invokingTransitionId: "urn:example:open-dialog",
  returningTransitionId: "urn:example:close-dialog",
  invokingModalityId: "keyboard",
  returningModalityId: "keyboard"
}
```

The IDs above are illustrative. Where needed to distinguish genuinely different modeled obligations, preserve a meaningful semantic entry context; do not add concrete path or occurrence context by default. For other supported check kinds use the source's stable semantic obligation/target. Do not assume one universal focus-specific subject shape works for all checks. A small explicit helper for the source contract is enough; no generic identity DSL, registry or plugin system.

All three generators must use the same canonical identity and deterministic slug rule. Do not include release, evaluation round, resolver/policy, path, concrete occurrence, execution ID, result, external issue status, or label in that identity. Do not use intended modality as if it were actual. If the required identity is unavailable, do not correlate a failure into an arbitrary finding. Same identity means the same semantic obligation, not proven identical implementation root cause.

Use an opaque URL-safe stable slug derived from the canonical identity (for example `f-<sha256>`), or reuse an already stable slug mapping. A slug need not be pretty; it must not change when the title changes. Reviewed aliases can retain existing meaningful persistent IDs where needed. No encounter-order identifiers. Keep any identity-version constant local to this rule, not a new versioning system. No legacy migration framework. Detect slug collisions rather than overwrite records.

## 6. View 1 — `views/experiences.ts`

Public function: `generateExperiences(raw, report)`.

Purpose: provide the complete data for the experience-by-release table. Each cell represents the number of **distinct findings actually manifested in that experience and release during the selected round**, not the number of failed checks or executions.

Read this file as the calculation of the table:

```text
Select current evaluation round
  → select actual check results in its reporting scope
  → attribute each result to experiences using canonical modeled subjects
  → derive finding slugs for valid correlated failures
  → group distinct slugs by experience and release
  → distinguish complete, partial and missing evaluation evidence
  → return rows in authored experience and release order
```

Do not calculate historical finding documents or issue history here. A cell gets a finding only if an actual failing manifestation belongs to that cell. The fact that a finding was seen in another experience, release, or round does not make it present here. Experience membership is determined from relevant check subjects, not the union of every operation on the path. Do not count setup/out-of-scope evidence.

Preserve the distinction between no findings and no evaluation. A successfully evaluated cell with no failures is `0`. A cell with incomplete coverage and some usable evidence is `partial` and its count is the known distinct findings, not a claim of full coverage. A cell without usable evidence is `not-evaluated` with a null count. Planned executions/checks and reached/verified evidence are needed only to make this distinction; calculate them locally, and expose reasons only as required by the view. A passing result elsewhere cannot satisfy a missing expected result by inference. Contradictions or missing/unknown identities must not falsely make a cell complete.

Proposed minimal component-ready shape (illustrative values, not a fixture):

```json
{
  "releases": ["33.0.12", "34.0.7", "35.0.4"],
  "experiences": [
    {
      "id": "file-actions",
      "label": "File actions",
      "releases": {
        "33.0.12": {
          "findingCount": 1,
          "findingSlugs": ["f-example"],
          "availability": "evaluated"
        },
        "34.0.7": {
          "findingCount": 0,
          "findingSlugs": [],
          "availability": "partial"
        },
        "35.0.4": {
          "findingCount": null,
          "findingSlugs": [],
          "availability": "not-evaluated"
        }
      }
    }
  ]
}
```

If the table does not need finding links or reason detail, keep only the fields needed for it; the rule that counts are based on distinct shared slugs remains mandatory. Do not introduce a separate relation object solely to represent this table's calculation.

## 7. View 2 — `views/findings.ts`

Public function: `generateFindings(raw, report)`.

Purpose: provide the list of distinct findings, including historically observed findings even if there are no current failures. The list is not derived by calling the detail generator or reading `finding.json`.

```text
Select current and historical evaluation rounds
  → collect in-scope, attributable/identifiable check results
  → group by stable finding subject
  → keep groups with at least one actual failure in selected history
  → derive current affected releases and experiences, dates and counts
  → attach linked issue status if available
  → return concise list items
```

A passing-only subject is not a finding. Historical groups remain visible even without current failures. Distinguish current failures from historical evidence and do not invent lifecycle states such as fixed, resolved, open or closed based on absence of failures. An issue may be closed while a failure persists. An unassigned experience does not by itself invalidate a real identified finding; preserve such a finding without inventing membership.

The list only needs summary data. Do not construct reproduction traces, full verification history or detail documents and then discard them. Use the same slug as in the other two views. A useful default order is current failures first, then stable slug order; preserve declared release order within each item.

Proposed minimal shape:

```json
[
  {
    "slug": "f-example",
    "title": "Focus restoration: destination dialog",
    "checkKind": "urn:openuji:check:focus-restore",
    "affectedReleases": ["33.0.12", "34.0.7"],
    "experienceIds": ["file-actions"],
    "failureObservationCount": 3,
    "firstObservedAt": "2026-12-07T09:00:00Z",
    "lastObservedAt": "2026-12-14T09:00:00Z",
    "issues": []
  }
]
```

Here affected releases/experiences and failure count describe current-round failures; date fields describe first/last failure evidence in selected history. Use explicit field names if these semantics would otherwise be ambiguous (e.g. `firstFailureAt`, `lastFailureAt`, `currentFailureCount`). If only round completion timestamps are available, use clearly named round-completion fields; do not pretend to know observation time. Titles use source labels, not identity. Exact presentation props may later evolve in rendering.

## 8. View 3 — `views/finding.ts`

Public function: `generateFindingDetails(raw, report)`.

Purpose: generate all individual finding view data in one map. Every key is a stable slug usable for selecting/rendering a finding's own page or other representation. The set of keys must equal the set of finding-list slugs for the same input and selection.

```text
Select current and historical evaluation rounds
  → group relevant actual check results by stable finding subject
  → keep groups with at least one actual failure
  → for each group, collect its evidence and reproduction references
  → derive current and historical verification information where available
  → attach issue links/status history if available
  → return object keyed by slug
```

Details contain actual failures, passes, unverifiable outcomes and explicit missing planned verification where genuinely attributable to the same obligation. Do not infer a pass from another path, a successful execution, completed scan or a closed ticket. Keep contradictory evidence visible if supplied from distinct valid executions. Preserve reproduction references and actual modality/materialisation evidence if present; never manufacture it from plans. Only include details useful for rendering, not copies of the entire evaluation dataset.

Proposed shape:

```json
{
  "f-example": {
    "slug": "f-example",
    "title": "Focus restoration: destination dialog",
    "checkKind": "urn:openuji:check:focus-restore",
    "subject": {
      "invokingTransitionId": "urn:example:open-dialog",
      "returningTransitionId": "urn:example:close-dialog"
    },
    "expectedBehavior": "Focus returns to the invoking control.",
    "affectedReleases": ["33.0.12", "34.0.7"],
    "experienceIds": ["file-actions"],
    "results": [],
    "reproductionPaths": [],
    "issues": []
  }
}
```

The arrays are illustrative placeholders, not actual output data. Retain enough result data to show release, evaluation round/date, outcome, relevant path/operation references and actual modalities; no parallel full observation/verification/verification-history objects if one plainly named collection can represent what the view needs. Missing planned results must be distinguishable from actual results, whether represented in the same display collection with an explicit kind or separately when clearer. Include only issue data required by this view. Shared small summary helpers are allowed, but do not call `generateFindings` from this generator.

## 9. Shared functions: extract rules, not a pipeline

Independence is a dependency rule, not a demand to duplicate all code. The generators may reuse small stateless functions such as:

- Select report rounds and current round.
- Resolve a canonical modeled subject and its authored experience membership.
- Compute a finding subject and its stable slug from actual check evidence.
- Select issue status as of a timestamp.
- Group results by subject, if needed by both finding views.

These are examples, not required modules. Keep a rule in a view file if no other view needs it. Shared functions must take explicit inputs and return plain values. Build indexes locally only when they make a specific calculation clearer. Never produce a shared `PreparedInput`, `CollectedEvidence`, `FindingCatalogue`, `ExecutionView`, or equivalent all-purpose container and pass it through every generator. Do not hide those containers inside a renamed helper or a service object. A local collection of grouped check results is perfectly fine.

A useful reading test: in the experience view, a reader should see selection, attribution, distinct counting and availability directly. In the list, a reader should see grouping and summary calculation directly. In the detail, a reader should see evidence selection and grouping directly. A helper may encapsulate a domain rule, but not the whole view.

## 10. Implementation sequence

1. Read the current package, the previous `stats.mvp.md` and `spec.md` for established reporting semantics, and existing scripts/configuration. Treat this task as the new authority for architecture and output; do not reinstate superseded publication or test requirements. Identify what can be retained as plain domain types and small functions.
2. Remove the old shared orchestration and unnecessary domain abstractions. Establish the minimal raw input contract, source limitation for axe/unverifiable results, and common stable identity rule. Do not introduce a new mock or adapter pipeline to fill missing upstream facts.
3. Implement `views/experiences.ts` first, starting from the actual table calculation. Implement `views/findings.ts` next, then `views/finding.ts`. Keep each view independently callable from raw data and selection.
4. Reduce `generate.ts` to three calls. Adapt existing CLI/package scripts to read supplied input and emit the three JSON files; remove obsolete publication/fixture-generation wiring. Keep unrelated scripts and web code intact.
5. Update README and existing agent guidance so that future changes begin at the view file, not by adding reporting stages. Remove or explicitly supersede contradictory architectural instructions; update the relevant MVP documentation minimally where it describes obsolete output contracts.
6. Run package type checking/build if available. If an actual supplied input is available, a normal generation invocation can verify that the CLI emits the three JSON files; this is not a request to create tests, fixtures or example input. If none is available, report that generation was not executed. Do not invent successful checks or outputs.

## 11. Acceptance criteria (implementation review, not a test plan)

- There are exactly three view entry files under `src/views/`, each responsible for its complete view calculation.
- `generate.ts` only calls the three independent generators with raw data and report selection; no shared computed state and no view-to-view dependency.
- The CLI output is exactly `experiences.json`, `findings.json`, `finding.json`; the third is a direct slug-keyed map, not an array or index of per-finding files.
- All generators independently use consistent identity/slug, scope and history rules; list slugs match detail keys and any table finding links resolve to those keys.
- Experience cells count distinct current manifested findings, never raw failures; missing evidence is distinct from an evaluated zero.
- Finding list does not build detail documents; experience view does not calculate finding summaries or history; detail does not call either of the other views.
- No dedicated axe domain, method catalogue, generic correlation framework, cache, shared reporting context, manifest or publication system. Source limitations are explicitly documented, not hidden by invented data.
- No tests, fixtures, mock generators, Storybook or web rendering changes are introduced as part of this task.
- Shared helpers are few, pure and meaningful; the implementation is readable without studying a chain of intermediate types or pipeline stages.
- README tells a developer where to start for each view and how to invoke generation using externally supplied data. Final agent response names any deliberate input/output changes, upstream limitations, files removed/retained and checks actually performed.

## 12. Guiding principle for future changes

> When a view needs another field, start in that view's generator. Calculate it from the supplied data. Extract a shared domain rule only when another view actually needs the same rule. Do not redesign the entire reporting architecture for one additional field.

The statistics package is a data generator for three views. It is not a reporting platform.
