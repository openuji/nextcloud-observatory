# Statistics data generator

`@nextcloud-observatory/statistics` is a view-first data generator that produces three JSON files for the Nextcloud Observatory rendering layer:

- `.data/views/experiences.json` — experience-by-release overview table
- `.data/views/findings.json` — list of distinct findings across selected history
- `.data/views/finding.json` — slug-keyed map of individual finding details

Each view is calculated independently from the same raw input (`RawEvaluationData`) and report selection (`ReportSelection`). Views do not depend on one another or on a shared precomputed reporting pipeline.

## Where to start

| View | Entry file | Public function | Output file |
| --- | --- | --- | --- |
| Experience overview | [`src/views/experiences.ts`](src/views/experiences.ts) | `generateExperiences(raw, report)` | `.data/views/experiences.json` |
| Findings list | [`src/views/findings.ts`](src/views/findings.ts) | `generateFindings(raw, report)` | `.data/views/findings.json` |
| Individual finding | [`src/views/finding.ts`](src/views/finding.ts) | `generateFindingDetails(raw, report)` | `.data/views/finding.json` |

Supporting files:

- [`src/generate.ts`](src/generate.ts) — invokes the three view generators independently.
- [`src/types.ts`](src/types.ts) — raw input, selection, and view output types.
- [`src/cli.ts`](src/cli.ts) — I/O shell reading externally supplied files and writing the three JSON files.
- [`src/helpers/rounds.ts`](src/helpers/rounds.ts) — selects completed matching evaluation rounds up to `asOf`.
- [`src/helpers/subjects.ts`](src/helpers/subjects.ts) — canonical subject alias/member resolution and authored experience lookup.
- [`src/helpers/finding-identity.ts`](src/helpers/finding-identity.ts) — actual modality derivation, focus finding subject, deterministic slug (`f-<sha256>` or reviewed alias), and titles.
- [`src/helpers/check-results.ts`](src/helpers/check-results.ts) — stateless check-result validation, deduplication, and focus occurrence resolution for a round.
- [`src/helpers/issues.ts`](src/helpers/issues.ts) — external issue status selection as of `issueAsOf`.

## Vocabulary

| Term | Meaning |
| --- | --- |
| `EvaluationRound` | One reporting batch of evaluations across releases with `startedAt` and optional `finishedAt`. |
| `PlannedExecution` | One intended run of a configured test for a release and input mode, with planned operations and checks. |
| `Execution` | One actual attempt of a planned execution; retries are distinct executions. |
| `Segment` / `Path` / `Operation` | Recorded journey execution provenance, retaining resolver/selection metadata and ordered operations with attempts and actual modalities. |
| `PlannedCheck` | A verification obligation with a source-owned `checkKind` and applicability (`applicable`, `not-applicable`, `unknown`). |
| `CheckResult` | One actual reported outcome (`passed`, `failed`, `unverifiable`, `not-applicable`) for a planned check in an execution. |
| `FindingSubject` | The stable semantic identity of an evaluated behavior, independent of execution, release, round, path, or label. |
| Finding | A `FindingSubject` with at least one valid failure observed in the selected history. |
| `Experience` | An authored Nextcloud reporting category mapped to canonical modeled subjects. |
| `IssueAssociation` / `IssueSnapshot` | External ticket links and timestamped status snapshots, independent of evaluation outcomes. |

## Raw input contract

Programmatic callers supply `RawEvaluationData` and `ReportSelection` directly:

```ts
import {
  generate,
  generateExperiences,
  generateFindings,
  generateFindingDetails,
} from "@nextcloud-observatory/statistics";

const views = generate(rawEvaluationData, {
  productId: "nextcloud",
  population: "release",
  asOf: "2026-12-14T09:00:00Z",
});
```

`RawEvaluationData` contains:

- `productId` and ordered `releases`
- `evaluationRounds` with `plannedExecutions` (`operations`, `checks`) and `executions` (`segments`, `checkResults`)
- canonical `subjects`, optional `subjectAliases`, optional reviewed `findingAliases`
- authored `experiences`
- optional external `issues` (`{ findingSlug, url }`) and `issueSnapshots` (`{ url, status, observedAt }`)

Check results follow the common check-level contract (`execution.checkResults`), with at most one result per `(checkId, execution.id)` (identical duplicates deduplicate; conflicting results throw). Retries are distinct executions. View functions never mutate caller inputs and never read the system clock.

## Source limitations

- **Focus restoration only**: Currently only `urn:openuji:check:focus-restore` has an explicit semantic finding subject (`productId`, `checkKind`, canonical invoking/returning transitions, and actual invoking/returning modalities). Other check kinds are not guessed or generically correlated; encountering an unsupported check kind leaves affected experience cells incomplete (`partial` or `not-evaluated`) and never fabricates a finding.
- **Axe alignment deferred**: There is no axe-specific reporting domain, scan/rule/node interpreter, or audit-scope pipeline in this package. Representing axe results as check-level obligations with stable semantic targets is upstream work.
- **Unverifiable vs. product failure**: Raw observer failures that lack independently confirmed defect evidence must arrive with `outcome: "unverifiable"` (not `"failed"`). Statistics does not parse unstructured failure messages to classify defects.
- **Return operation provenance**: Focus restoration checks require unambiguous invoking and returning operations and actual modalities from executed attempts. Intended modalities are never substituted as actual modalities; they are used only in `views/finding.ts` to associate missing planned verification gaps with an already-established finding.

## CLI usage

Supply raw evaluation JSON and authored definitions from outside the package:

```sh
pnpm stats \
  --input path/to/evaluations.json \
  --experiences observatories/nextcloud/experiences.yaml \
  --issues observatories/nextcloud/issues.yaml \
  --snapshots path/to/issue-snapshots.json \
  --as-of 2026-12-14T09:00:00Z \
  --out .data/views
```

Options:

- `--input` (required): JSON file containing raw evaluation data (may also embed `experiences`, `issues`, and `issueSnapshots`).
- `--as-of` (required): ISO-8601 timestamp cutoff for completed rounds and check results.
- `--experiences`: YAML or JSON file with authored experiences (overrides/supplies `experiences`).
- `--issues`: Optional YAML or JSON file with external issue associations.
- `--snapshots`: Optional JSON file with timestamped issue snapshots.
- `--evaluation-round`: Optional specific completed round ID (defaults to the latest matching round at or before `--as-of`).
- `--issue-as-of`: Optional ISO-8601 cutoff for issue snapshots (defaults to `--as-of`; cannot exceed `--as-of`).
- `--product`: Product ID (defaults to `input.productId`).
- `--population`: `release` (default) or `pr`.
- `--platform`, `--touchpoint`, `--browser`, `--device`: Explicit scope (defaults to `desktop`, `web`, `chromium`, `desktop`).
- `--out`: Destination directory (defaults to `.data/views`). Writes `experiences.json`, `findings.json`, and `finding.json`.

## Build and type-check

From the repository root:

```sh
pnpm check:stats
pnpm --filter @nextcloud-observatory/statistics build
```
