# Statistics data generation

This package implements the three projections in [`stats.mvp.md`](../../stats.mvp.md): the experience matrix, findings list, and finding detail. It publishes JSON for later rendering. All included evaluation facts, methods, tickets, and evidence are synthetic; they are not claims about Nextcloud defects.

## Run

From the repository root, using Node 22.23.5 and pnpm 11.25.0:

```sh
pnpm install --frozen-lockfile
pnpm mock
pnpm stats:mock
pnpm check:stats
pnpm test:stats
```

`pnpm mock` generates normalized input at `.data/mock/evaluations.json`. `pnpm stats:mock` regenerates that input and publishes the latest completed release cycle at the fixed reporting time `2026-12-14T09:00:00Z`. Neither command starts a browser, executes evaluations, contacts a service, or uses the system clock. Generated files are ignored by Git.

Root `pnpm test` also runs the existing web unit tests. Statistics tests use Node's built-in test runner, with literal expectations independent of the generator.

To report on other local inputs:

```sh
pnpm stats --input .data/mock/evaluations.json \
  --experiences observatories/nextcloud/experiences.yaml \
  --issues packages/statistics/test/fixtures/issues.yaml \
  --snapshots packages/statistics/test/fixtures/issue-snapshots.json \
  --cycle cycle-2 --as-of 2026-12-14T09:00:00Z \
  --issue-as-of 2026-12-10T20:00:00Z \
  --out .data/reports/historical-nextcloud
```

`--as-of` is mandatory. The default population is `release`; default scope is desktop/web/chromium/desktop. `--product`, `--population`, `--platform`, `--touchpoint`, `--browser`, and `--device` select other explicitly recorded scope. `--help` lists the options. Issue-as-of defaults to report-as-of and cannot exceed it.

## API and inputs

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

`generate` is synchronous and pure. It validates and copies its inputs. `publish` validates cross-projection integrity before writing. The exported TypeScript contracts are defined in `src/schema.ts` and `src/types.ts`; runtime schemas live beside the input types.

The normalized input has `schemaVersion: 2`, independent of the published JSON's `schemaVersion: 1`. There is no migration system or production reader for the original schema. The original source-mock files remain unchanged; `test/fixtures/legacy-reader.mjs` supplies explicit synthetic facts only for regression tests. The new mock generator does not read the original format.

The normalized records contain:

- Product, exact ordered releases, methods, canonical subjects with source document/revision/IDs, and optional explicit subject aliases.
- Cycles with population, exact environment scope, explicit start/completion times, planned slots, expected operations/checks, and actual executions.
- Source-qualified execution/segment/path/operation/attempt/check/observation IDs. Path operation arrays preserve trace order. A planned operation and its actual occurrences have separate identities linked by `planId`.
- Checks describing semantic roles, applicability, checkpoint/target operations, and optional intended modalities. Runtime axe node observations may reference a planned `scanId` without inventing a per-node planned check.
- Actual observations with their outcomes, relevant operation/attempt roles, checkpoint, targets, optional observation time, and evidence. Actual modalities come only from recorded operations/attempts; input-mode names are not modalities.

Planned `intendedModalities` can associate a **missing or not-executed verification** with its intended semantic obligation. They never fill in unknown actual modality or correlate an actual failure. A verification reference contains either an actual observation reference or the explicit planned check/operations and gap reason. No synthetic observation is created for missing execution or verification.

Experience definitions are first-class Nextcloud Observatory data in `observatories/nextcloud/experiences.yaml`. The package does not contain its taxonomy. Membership uses exact canonical subject references; composites expand only through explicit `members`. Attribution applies to the actual manifestation's operations; focus uses its invoking/return roles. It never inherits every experience visited by the path or by another manifestation of the finding.

Real maintained issue associations belong in `observatories/nextcloud/issues.yaml`, currently empty. Mock associations/snapshots remain under test fixtures. Each issue's latest snapshot at or before issue-as-of is independent of evaluation outcomes. Missing snapshots mean unknown ticket status.

## Reporting dataflow

[`generate.ts`](src/generate.ts) joins finite typed collections. Normalization validates every supplied cycle. `selectEvaluation` chooses the eligible history; `buildExecutionView` in [`execution-view.ts`](src/execution-view.ts) builds its operation, check and trace indexes once. The complete execution view stays at the generation boundary; calculations receive only the collections they use. Resolved observations keep their published record and optional typed semantic candidate together. The candidate's key and semantic fields come from the same correlation rule; projections never parse the key back into a subject. Actual verifications and planned gaps retain provenance even without a candidate; only known candidates join finding history.

```mermaid
flowchart TD
  N[normalizeEvaluation] --> S[selectEvaluation]
  S --> EV[buildExecutionView]
  N --> M[resolveExperienceMembership]
  C[Authored experience catalogue] --> M
  EV --> O[resolveObservations]
  M --> O
  O --> F[identifyFindings: groups and identities]
  O --> V[actualVerifications]
  EV --> V
  EV --> G[plannedVerificationGaps]
  O --> G
  M --> G
  O --> K[experienceFindingMemberships]
  F --> K
  subgraph A[experienceAvailability]
    AF[availabilityFactsByCell] --> AC[evaluateAvailabilityCell]
  end
  EV --> AF
  O --> AF
  G -->|diagnostics| AF
  M --> AF
  EV --> J[experienceJourneys]
  M --> J
  K --> X[projectExperiences]
  AC --> X
  J --> X
  I[Issue links and snapshots] --> IH[validateIssueInputs / issuesAsOf]
  F --> L[projectFindingSummaries]
  IH --> L
  F --> D[projectFindingDetails]
  L --> D
  IH --> D
  V --> D
  G --> D
  EV -->|ordered traces| D
  X --> Z[assembleDataset / finalizeDataset]
  L --> Z
  D --> Z
  O -->|diagnostics| Z
  G -->|diagnostics| Z
  Z --> P[validateDataset / publish]
```

The calculations also receive their explicit method/subject definitions and report selection metadata where listed below. Finalization receives the supplied evidence assets.

| Calculation | Inputs | Output |
|---|---|---|
| `normalizeEvaluation`, `resolveExperienceMembership` | Evaluation records; authored catalogue and canonical subjects | Validated hierarchy, methods, subjects, aliases; catalogue and subject membership lookup |
| `selectEvaluation` | Normalized cycles/releases and requested scope/as-of | Eligible history, current cycle, ordered releases and reporting timestamps |
| `buildExecutionView` | Selected history and current cycle | Planned slots, execution contexts, operation/check/trace indexes and current-cycle view |
| `resolveObservations` | Selected actual executions and provenance, methods, membership, report as-of | Actual records with optional semantic candidates; attribution/result diagnostics |
| `actualVerifications`, `plannedVerificationGaps` | Resolved actual observations and checks; selected plans/executions/operations, methods and membership | Separate actual verification entries and planned gaps; gap/contradiction diagnostics |
| `identifyFindings` | Resolved observations and reviewed aliases | Groups containing at least one failure, all associated actual outcomes, and one candidate-to-finding ID lookup |
| `experienceFindingMemberships` | Current-cycle failure manifestations and finding identities | Distinct finding IDs by experience and release |
| `availabilityFactsByCell` | Current availability evidence, experience axes and attribution rules | Per-cell planned obligations, reached IDs, verified check IDs, usable-result flag and scoped diagnostic codes |
| `evaluateAvailabilityCell` | One cell's facts | Availability and sorted completeness reasons; `experienceAvailability` applies this evaluator to all cells |
| `experienceJourneys` | Current actual operations, planned checks, methods and membership | Distinct exercised journey IDs per experience |
| `projectExperiences` | Catalogue labels, ordered releases and the three experience relations | Matrix rows; no issues or rendered finding documents |
| `validateIssueInputs`, `issuesAsOf` | Independent issue inputs, synthetic marker and issue-as-of | Validated issue histories and latest eligible summaries by finding ID |
| `projectFindingSummaries` | Identified groups, current cycle/releases, issue histories and method/subject definitions | Ordered findings list, including historical findings with no current failures |
| `projectFindingDetails` | The same groups and summaries, actual/gap verification entries, traces, issue histories, selected cycles/releases and definitions | Detail documents reusing the supplied summaries |
| `assembleDataset`, `finalizeDataset` | Metadata, matrix, summaries, details, diagnostics and evidence assets | Unchanged output v1, resolved evidence and deterministic publication revision |

Related inputs are grouped by responsibility: attribution rules contain methods and the experience lookup; experience axes contain catalogue labels and release order; detail evidence contains verification entries, traces and issue histories. These records expose their fields directly and carry no general access to the evaluation input.

Availability answers four questions for one cell: what was **planned**, what was **reached**, what was **verified**, and what is **missing**. Its fact builder joins indexed collections once and retains the original planned operation/check references. A usable current result can satisfy a planned check even when its experience attribution differs; the separate `hasUsableResult` flag depends on the observation's own experience and release. The evaluator preserves that distinction when choosing availability and reasons.

To trace a matrix cell, follow each current failed observation's own experience IDs through the identity lookup, then join availability and journey membership. To trace a detail, follow the same candidate into its group and join actual results and planned gaps by key; reproduction paths come only from actual failures. A list can be produced before any detail, and matrix calculation needs neither projection nor issue inputs. See [`test/refactor.test.mjs`](test/refactor.test.mjs) for projection independence and [`test/availability.test.mjs`](test/availability.test.mjs) for cell facts and evaluation rules.

## Identity and interpretation

Correlation algorithm v1 uses canonical, sorted-key JSON and SHA-256 finding IDs (`f-` plus the full hexadecimal digest of the candidate-key string). Focus keys contain product, requirement, invoking/returning topology, optional entry/context, and the role-qualified actual modality pair. Axe keys contain product, requirement, rule, stable affected semantic control, and explicit semantic context. Method revision, resolver, release, concrete file, path, and materialisation do not independently split findings. The baseline uses three literal reviewed key-to-ID aliases, F1/F2/F3. No finding definition is needed for discovery.

Semantic finding identity, actual observation identity, and verification state are separate. Repeated ingestion deduplicates immutable IDs; distinct observations with identical messages remain distinct. A shared semantic obligation supports correlation, not a claim of identical implementation root cause. Unknown required semantics/modality retain uncorrelated failures and provenance in manifest diagnostics.

Only verified failures create findings. Passes, unverifiable outcomes, and known planned gaps attach to an existing semantic finding's evidence. Scan completion without explicit target/rule evaluation never becomes passing evidence for that target. Primary failures remain visible when fallback or retry attempts pass. Materialisation references are optional execution evidence only.

The matrix uses current-cycle failures, while the list retains historically known findings. Counts are distinct ID-set lengths. Historical failure counts never enter current summary counts. Summary dates are cycle completion times; actual observation times appear only when supplied. No aggregate finding status, lifecycle, inferred fix, score, or comparison variant is produced.

Completeness is measured against the explicit plan:

- `evaluated`: intended operations and applicable checks/scan scopes have usable verification.
- `partial`: usable evidence exists, but planned scope, verification, identity, or attribution has a gap. Counts are lower bounds.
- `not-evaluated`: no usable verification in that scope; `findingCount` is `null`, never a clean zero. Reasons distinguish not planned and no applicable checks.

An evaluated zero means no failure was observed in the planned scope, not accessibility conformance. Journey counts use distinct configured items actually exercised, excluding setup. Experience counts overlap and are not additive globally.

## Local dataset

```text
.data/reports/nextcloud/
  index.json
  experiences.json
  findings/index.json
  findings/<id>.json
  evidence/...                # only referenced, supplied synthetic text/JSON
```

List and detail reuse the same summary. Detail contains actual observations, ordered paths, failing reproduction-path references, current verification, per-cycle/per-release history, and issue snapshots. Checkpoint, target, invoking, and return references retain their execution context. Empty verification sets are not passes. Missing media or absent evidence assets are explicitly unavailable.

Publication uses a temporary sibling directory, writes all files and the final manifest, checks staged contents, then replaces the destination with rollback of an unsuccessful promotion. The previous directory is only a temporary backup and is removed after success. There is no persistent revision store or directory-pointer infrastructure. The manifest's deterministic publication revision is a content identifier. Run this local publisher with one writer and consume the dataset after it completes; concurrent serving and production atomic publication are out of scope. Nonempty unrelated destination directories are not replaced.

## Future adapter boundary

The core has no journey-mesh imports. A future adapter must supply verified actual modality and attempt/fallback links, source-qualified semantic topology, planned scope, stable axe target/occurrence identity, verified versus unverifiable outcomes, and real timestamps/evidence only when recorded. Unknown facts must stay unknown. Default input-mode labels, selectors/messages, absent violations, successful execution, and ticket closure cannot substitute for these facts.

The MVP intentionally omits real evaluations/jobs, live issue fetching, frontend integration, coverage dashboards, lifecycle classification, persistent storage, and production publication. These remain separate tasks.
