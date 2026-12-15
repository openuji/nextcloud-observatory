# Statistics data generation

This package produces three independent reporting projections: the experience matrix, findings list and finding details. It implements [`stats.mvp.md`](../../stats.mvp.md), amended by [`refactor.md`](../../refactor.md). Included evaluations, issue snapshots and evidence are synthetic; they make no claims about Nextcloud defects.

## Run

From the repository root with Node 22.23.5 and pnpm 11.25.0:

```sh
pnpm install --frozen-lockfile
pnpm mock
pnpm stats:mock
pnpm check:stats
pnpm test:stats
```

`pnpm mock` writes normalized input to `.data/mock/evaluations.json`. `pnpm stats:mock` regenerates it and publishes `.data/reports/nextcloud` at the fixed as-of time `2026-12-14T09:00:00Z`. Generation never starts a browser, executes jobs, contacts a service or uses the system clock. Generated files are ignored by Git.

For an explicitly selected historical round:

```sh
pnpm stats --input .data/mock/evaluations.json \
  --experiences observatories/nextcloud/experiences.yaml \
  --issues packages/statistics/test/fixtures/issues.yaml \
  --snapshots packages/statistics/test/fixtures/issue-snapshots.json \
  --evaluation-round cycle-2 --as-of 2026-12-14T09:00:00Z \
  --issue-as-of 2026-12-10T20:00:00Z \
  --out .data/reports/historical-nextcloud
```

`--as-of` is mandatory. Default population is `release`; default scope is desktop/web/chromium/desktop. `--product`, `--population`, `--platform`, `--touchpoint`, `--browser` and `--device` select explicitly recorded scope. Issue-as-of defaults to report-as-of and cannot exceed it. There is no `--cycle` alias.

## Vocabulary and ownership

| Term                                         | Meaning and authority                                                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Evaluation round                             | Observatory-owned, explicitly grouped product evaluation with a planned release/test/input inventory. `finishedAt` means the round closed, including failed, blocked or missing executions. |
| Planned execution                            | One expected release/test/input-mode execution. It can have zero or several actual executions/retries.                                                                                      |
| Execution, segment, path/proposal, operation | Recorded source facts and provenance. An execution is not a round. Ordered operations remain ordered.                                                                                       |
| Resolver and policies                        | Source-owned path selection. Resolvers do not select checks or establish verification requirements.                                                                                         |
| Check provider and check kind                | A provider derives checks on a replayed path. Providers and kinds have separate identities; multiple providers can emit the same kind.                                                      |
| Observer                                     | Responsible source verifier or independent runtime auditor. Represented check-observer authorization is validated.                                                                          |
| Observation                                  | One actual normalized result, distinct from a persistent finding.                                                                                                                           |
| Finding subject                              | Source-specific semantic identity; it can have only passing evidence and therefore no finding. Statistics owns its correlation key and finding ID.                                          |
| Experience and issue association             | Authored observatory data. Issue status never establishes an evaluation result.                                                                                                             |

Canonical model subjects use full IRIs, original source IDs/document/revision and explicit reviewed aliases. Environment, occurrence, proposal/session, input mode, actual attempts and materialisation references remain provenance. Descriptive labels, versions and WCAG associations are not finding identity or conformance claims.

## API and normalized input v3

```ts
import { generate, publish } from "@nextcloud-observatory/statistics";
const dataset = generate(
  { evaluations, experiences, issues, snapshots },
  {
    productId: "nextcloud",
    population: "release",
    asOf: "2026-12-14T09:00:00Z",
  },
);
await publish(dataset, { outDir: ".data/reports/nextcloud" });
```

`generate` is synchronous and pure, validates and copies supplied inputs, and returns all projections. `publish` validates their integrity before writing. Exact input runtime contracts are in [`schema.ts`](src/schema.ts); public output types are in [`types.ts`](src/types.ts). `ReportSelection.evaluationRoundId` selects a closed round; otherwise the latest eligible closed round wins, even with no actual executions. All earlier selected-scope rounds remain available for history.

The input envelope contains `schemaVersion: 3`, `synthetic`, `productId`, `sourceRevision`, ordered `releases`, canonical `subjects`, `subjectAliases`, reviewed `findingAliases`, `evaluationRounds` and `evidenceAssets`. Rounds contain `plannedExecutions` and separate actual `executions`. Plans hold expected `operations`, `checks` and `auditScopes`; executions hold segments/paths/operations, optional `checkObservers`, actual `auditCaptures` and observations.

Planned operations record kind (`state`, `transition`, `control-flow`), canonical subject, configured journey and scope. Actual occurrences link through `planId`; attempts retain outcome, modality, gestures, materialisation and fallback provenance. Unknown actual modality stays absent, including mixed or ambiguous attempts. An explicitly associated attempt owns its actual modality. Input-mode names never fill it in.

A normalized focus plan check illustrates the reporting boundary:

```json
{
  "id": "source:run/test/check-17",
  "checkKind": "urn:openuji:check:focus-restore",
  "checkpointOperationId": "source:plan/state-after-return",
  "targetOperationId": "source:plan/invocation",
  "invokingTransitionId": "urn:model:open-settings",
  "returningTransitionId": "urn:model:close-settings",
  "returningOperationId": "source:plan/return",
  "applicability": "applicable",
  "source": {
    "id": "check-17",
    "at": "op-state-after-return",
    "target": "op-invocation",
    "references": {
      "checkProvider": "focus/restore",
      "targetEdge": "urn:model:open-settings",
      "afterEdge": "urn:model:close-settings"
    }
  }
}
```

`checkpointOperationId` is a state checkpoint. `targetOperationId` is the invoking transition operation. `returningOperationId` is an optional normalized extraction supplement, not an existing upstream `PlanCheck` field. Supply it only when the checkpoint/provenance relationship uniquely supports that occurrence. Matching the first occurrence of an edge is insufficient; path/session boundaries cannot be crossed. Actual `invokingOperationId`/`returningOperationId` and optional attempt IDs are independently validated against the plan and execution. Intended modality fields are named `intendedInvokingModalityId` and `intendedReturningModalityId`; they associate planned gaps only.

Observations use a `type` discriminant:

- `check-result`: `checkId`, authoritative `checkKind`, checkpoint/target and explicit focus transition/operation/attempt fields. Normalization preserves `checkLabel`, `checkSource` and optional original `rawResult`. Source identity is `(checkId, executionId)`. Exact duplicate views deduplicate, including different wrapper IDs; conflicting facts for that identity reject input. Different outcomes require distinct legitimate checks/executions.
- `axe-node`: `observerKind: "axe"`, `observerId`, qualified `auditId`, `scanId`, category, `ruleId`, `nodeIndex`, optional established `controlId`/`controlOperationId`, checkpoint, selectors, evidence and available rule/engine metadata. Occurrence identity includes execution, observer, audit, scan, category, rule and node index. Different raw scans remain distinct even when selectors overlap.

Axe has no fabricated per-node `PlanCheck`. Planned audit scopes specify operations, known controls and applicability; captures record completed/failed/not-applicable status separately. A completed scan can satisfy its scope but cannot supply a historical target pass or make a cell usable by itself. Explicit node/rule results establish usable target evidence. Incomplete nodes are unverifiable; inapplicability is not passing evidence. Missing canonical control identity retains a verified failure with diagnostics/evidence, without a selector/message/page-based finding.

The baseline's known target-level axe outcomes and missing evaluations are synthetic. Its audit scopes explicitly mark `synthetic: true` and `syntheticTargetRuleId`; this optional supplement only associates missing/not-executed audit scope with known historical subjects. It does not declare a journey-mesh check or infer a target result from capture completion. Real ingestion must not invent this supplement.

Experience definitions live in `observatories/nextcloud/experiences.yaml`; exact canonical membership and explicitly authored composite expansion establish attribution. Focus uses each manifestation's invoking/returning operations. Axe uses its affected operation/control. No observation inherits all experiences visited by a path or finding group. Maintained real issue associations remain in `observatories/nextcloud/issues.yaml`, currently empty; mock links/snapshots remain test fixtures.

## Reporting dataflow

```mermaid
flowchart TD
  N[normalizeEvaluation] --> S[selectEvaluation]
  S --> EV[buildExecutionView]
  N --> M[resolveExperienceMembership]
  EV --> O[resolveObservations: attribution and optional subject/key]
  M --> O
  O --> F[identifyFindings: groups and identities]
  O --> V[actualVerifications]
  EV --> G[plannedVerificationGaps]
  O --> G
  F --> K[experienceFindingMemberships]
  O --> K
  EV --> AF[availabilityFactsByCell]
  O --> AF
  G -->|diagnostics| AF
  AF --> AC[evaluateAvailabilityCell]
  EV --> J[experienceJourneys]
  K --> X[projectExperiences]
  AC --> X
  J --> X
  I[Independent issue links/snapshots] --> IH[issuesAsOf]
  F --> L[projectFindingSummaries]
  IH --> L
  F --> D[projectFindingDetails]
  L --> D
  V --> D
  G --> D
  EV -->|ordered traces| D
  X --> Z[assembleDataset / finalizeDataset]
  L --> Z
  D --> Z
  Z --> P[validateDataset / publish]
```

Normalization validates all supplied rounds, including unselected history. Selection and execution indexing stay separate. Calculations receive explicit responsibility-scoped collections: attribution rules contain experience membership; `ExperienceReportScope` contains authored rows and release columns; detail evidence contains verification entries, traces and issue histories. There is no shared global calculation context.

Resolved observations retain their actual record, optional structured `FindingSubject` and `findingSubjectKey`. Correlation occurs before projections; keys are never parsed to recover fields. Actual results and planned gaps remain distinct. Only groups with verified failures become findings; matching actual passes/unverifiable results and known planned gaps then join their history. Primary failures survive fallback continuation and retries. A failed operation alone never establishes a failed focus check.

Matrix membership, availability and journey membership are independent calculations. `ExperienceEvaluationEvidence` retains planned scope, reached planned execution/operation IDs, verified check IDs, completed audit scope IDs, usable-result flag and scoped diagnostic codes. Check/scope satisfaction does not imply usable attribution to every cell. Availability reasons retain their prior meanings, including `no-applicable-checks` for absence of applicable check/audit obligations:

- `evaluated`: usable evidence and complete explicitly planned scope.
- `partial`: usable evidence with missing scope, verification, identity or attribution; counts are lower bounds.
- `not-evaluated`: no usable evidence; `findingCount` is `null`, never a clean zero.

Summary timestamps are round completion times. Actual observation timestamps are emitted only when supplied. Issue snapshots are selected independently at/before issue-as-of. There is no lifecycle status, inferred fix, materialisation aggregate or accessibility score.

## Correlation v2 and output v2

`focusFindingSubject` identifies product, actual focus check kind, canonical invoking/returning transitions and their actual modality pair. `axeFindingSubject` identifies product, actual observer kind, rule and canonical control. No extra model discriminator is established by current fixtures. Unknown required facts are never wildcards; unsupported kinds retain evidence and diagnostics without guessed semantics. Provider/resolver names, policies, instance IDs, labels, releases, versions, concrete files and materialisations do not split these subjects.

`findingSubjectKey` is sorted-key canonical JSON of the typed identity, including `version: 2`. The existing helper computes the ID as `f-` plus SHA-256 of `JSON.stringify(findingSubjectKey)` (canonical encoding of the key string). Finding aliases are reviewed literal key-to-ID mappings, with collision validation. F1/F2/F3 survive through updated literal aliases; unaliased hash IDs intentionally change. Publication revisions hash the canonical complete dataset/evidence with blank revision stamps, then stamp every projection.

Every output envelope has `{ schemaVersion: 2, publicationRevision, evaluationRoundId }`. The files are:

| File                  | Additional fields                                                                                                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.json`          | product/synthetic/population/scope, ordered release IDs, `evaluationRoundFinishedAt`, as-of timestamps, revisions `{ source, mapping, issues, correlation: 2 }`, projection paths, incompleteness and diagnostics                                               |
| `experiences.json`    | ordered release IDs and experience rows; each row retains label, distinct journey IDs/count and release cells `{ availability, findingIds, findingCount, reasons }`                                                                                             |
| `findings/index.json` | incompleteness and ordered summaries, including historically known findings without current failures                                                                                                                                                            |
| `findings/<id>.json`  | shared summary, `correlationVersion: 2`, structured `findingSubject`, `findingSubjectKey`, canonical model `sourceRefs`, nullable `expectedBehavior`, actual observations, ordered paths, reproduction paths, current verification, history and issue snapshots |

A summary contains `id`, `title`, either `checkKind`/`checkLabel` or `observerKind: "axe"`/`observerLabel`/`ruleId`/`ruleLabel`, affected releases, historical/current experience and journey arrays, current `failureObservationCount`, `firstFailureRoundFinishedAt`, `lastFailureRoundFinishedAt`, `lastEvaluatedRoundFinishedAt`, issues and `detailHref`. List and detail reuse exactly the same summary. Source check labels and axe rule descriptions are explanatory; focus has one small static expected-behavior fallback. Missing descriptions do not discard evidence; unknown expected behavior is `null`.

Compact projection excerpts (revision stamps and unrelated fields omitted here):

```json
{
  "experienceId": "move-copy",
  "label": "Move and copy files",
  "journeyIds": ["B"],
  "journeyCount": 1,
  "releases": {
    "33.0.12": {
      "availability": "evaluated",
      "findingIds": ["F2", "F3"],
      "findingCount": 2,
      "reasons": []
    }
  }
}
```

```json
{
  "id": "F1",
  "title": "Synthetic accessible label check: File selection control",
  "observerKind": "axe",
  "observerLabel": "axe",
  "ruleId": "label",
  "ruleLabel": "Synthetic accessible label check",
  "failureObservationCount": 6,
  "detailHref": "findings/F1.json"
}
```

```json
{
  "correlationVersion": 2,
  "findingSubject": {
    "version": 2,
    "productId": "nextcloud",
    "checkKind": "urn:openuji:check:focus-restore",
    "invokingTransitionId": "urn:nextcloud:mock:m1",
    "returningTransitionId": "urn:nextcloud:mock:m4",
    "invokingModalityId": "keyboard",
    "returningModalityId": "keyboard"
  },
  "findingSubjectKey": "{\"checkKind\":\"urn:openuji:check:focus-restore\",\"invokingModalityId\":\"keyboard\",\"invokingTransitionId\":\"urn:nextcloud:mock:m1\",\"productId\":\"nextcloud\",\"returningModalityId\":\"keyboard\",\"returningTransitionId\":\"urn:nextcloud:mock:m4\",\"version\":2}"
}
```

Verification/history retain per-release/per-round outcome sets for passed, failed, unverifiable, not-applicable, not-executed and missing-result. References contain actual observation provenance or explicit planned check/audit scope and gap reason, without fabricated observations. Empty sets are not passes. Actual records retain `plannedExecutionId`, original `inputModeId`, execution/environment, operation/attempt/modalities and evidence. Reproduction paths contain verified failures only.

## One-time local regeneration and verification

Input v2, output v1 and correlation v1 are deliberately superseded. There is no production v1 input/output reader, dual vocabulary or migration framework. Existing generated reports have no external ID consumers; `apps/web` has no statistics data boundary. Regenerate local input/output with `pnpm stats:mock`. The publisher recognizes complete generated v1 or v2 directories only to replace them; unrelated files/directories, symlinks and incomplete outputs are refused. It stages a full snapshot, checks written contents, promotes with rollback and removes the temporary backup after success. Run one local writer; production concurrent serving is outside this MVP.

Archived `source-mock/` files remain byte-for-byte unchanged. The test-local legacy reader supplies explicit synthetic facts for regression only. Active fixtures now have real state checkpoints, distinct plan/actual operations, independent audit scopes/captures/nodes, source provenance and one result per check/execution. Duplicate-looking focus results use separate operation/check occurrences; contradictory and fallback fixtures use separately verified retry executions and retain failed operation/attempt evidence. Baseline matrix, 11 current failures (F1=6/F2=4/F3=1), F3's two passes and issue/history semantics remain literal independent assertions. Old output hashes intentionally change; tests retain literal new revisions, repeatability, shuffled collection equivalence, frozen inputs and projection independence.

`test/fixtures/published-v1.json` is a frozen complete empty report generated from observatory commit `dfca4307d9fb0f8cec9f598c738b6d38be2e3aa6`, used only to test destination replacement. `test/fixtures/source-shaped.mjs` contains small source-contract excerpts and test-only conversion; it is not a complete run-record loader, browser test or upstream integration. Its source evidence includes original plan/action/audit data and explicitly marked synthetic supplements.

## Future adapter boundary and remaining source gaps

The reference is [journey-mesh commit 27060aa](https://github.com/openuji/journey-mesh/tree/27060aa293966e4091384487537443d8da6e0282), not an npm publication claim. No journey-mesh package is installed in this repository; exact source identifiers are documented literals. The source-shaped fixture uses recorded `observability:keyboard`/`observability:pointer`; baseline `keyboard`/`mouse` are explicitly declared synthetic modality IDs.

1. [`JourneyCheckResult`](https://github.com/openuji/journey-mesh/blob/27060aa293966e4091384487537443d8da6e0282/packages/core/src/observations.ts) has only passed/failed. The focus observer reports both confirmed not-focused and unavailable capability as failed. The future adapter must retain raw evidence and classify unavailable/unknown as unverifiable without parsing messages. A structured upstream outcome would require updates across validation, host verdict, readers/reporters and tests. The test conversion defaults raw failures to unverifiable unless an explicit synthetic supplement establishes the normalized outcome.
2. `PlanCheck.at` is a state checkpoint; `afterEdge`/`targetEdge` are semantic references. A real extraction must prove the actual return occurrence. Ambiguity stays unknown; an explicit upstream return anchor remains a possible later enhancement.
3. Recorded input actions include modality, materialization, command, step/gesture and execution/operation IDs. Mapping them to the relevant attempt can require additional provenance, especially under fallback/mixed modalities. Keep all raw evidence and do not infer actual modality from intention.
4. Axe audit nodes need not be modeled controls. Establish an explicit target mapping or retain unknown control identity and evidence. Selectors/messages are not stable identity. Capture failure and incomplete/inapplicable results remain distinct from target success.
5. The focus provider may omit a check when the suspended source is gone. Absence proves neither a pass nor successor correctness. Initial focus, successor, containment and visibility require their own future source checks/capabilities.
6. A run record is one suite invocation, not the observatory round inventory. Missing runs cannot disclose their own plan. Future job configuration/plan artifacts must supply known expected release/test/input scope; unavailable scope remains unknown.

Real ingestion/jobs, live issues, frontend integration, coverage dashboards, lifecycle classification, persistent storage and production publication remain separate tasks.
