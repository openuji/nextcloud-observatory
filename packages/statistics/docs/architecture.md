# Statistics Architecture

`@nextcloud-observatory/statistics` is a view-first data generator producing three JSON documents (`experiences.json`, `findings.json`, and `finding.json`) from externally supplied raw evaluation data, authored experiences, and report selection.

## Layers and roles

- **`src/views/`** (`experiences.ts`, `findings.ts`, `finding.ts`): Three independent pure view generators, each starting directly from `(raw, experiences, report)`.
- **`src/helpers/`** (`rounds.ts`, `subjects.ts`, `finding-identity.ts`, `check-results.ts`, `issues.ts`): Narrow, stateless pure domain rules reused across views.
- **`src/generate.ts`**: Orchestration entry point invoking the three view generators independently.
- **`src/types.ts`**: Shared raw input, authored experience, report selection, and view output types.
- **`src/cli.ts`**: Imperative I/O shell reading supplied files, validating input shape at the boundary, and writing the three JSON files.
- **`src/index.ts`**: Public package exports.

## Invariants

1. `src/views/` contains exactly the three view entry files (`experiences.ts`, `findings.ts`, `finding.ts`).
2. View generators never import or call one another, `generate.ts`, `cli.ts`, or filesystem modules.
3. Helpers under `src/helpers/` remain stateless pure functions and never import from `src/views/`, `generate.ts`, `cli.ts`, or filesystem modules.
4. `src/generate.ts` only invokes the three independent view generators with the original raw input, authored experiences, and report selection, without shared precomputed reporting state.
5. View generators and helpers never read the system clock (`Date.now()` or zero-argument `new Date()`).
6. All functions under `src/` stay within the cyclomatic complexity limit enforced by `scripts/complexity.mjs`.
7. Check results enter through a single check-level abstraction with no observer-specific reporting pipeline (such as an axe scan/rule/node domain), manifest, or publication engine.
8. Experience definitions and their model-subject membership are owned by the Observatory and supplied independently of evaluation data; evaluation sources provide evidence, and statistics derives experience attribution from the authored definitions.
