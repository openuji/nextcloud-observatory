# Working in this repository

Read [docs/architecture.md](docs/architecture.md) first. It holds the layers,
roles and invariants; the code is the reference for everything else.

Before you finish a change, run:

```sh
pnpm build && pnpm typecheck && pnpm lint
```

## Documentation

Keep the documentation to architecture and invariants. Do not add markdown that
restates APIs, options, file formats or CLI usage: that belongs in code (types,
the configuration schema, JSDoc, `--help`). When you change an invariant, change
`docs/architecture.md` and the check that enforces it in the same commit.

Architectural invariants must be single-sentence, implementation-independent boundary rules. Do not extend an invariant to describe a bug fix, algorithm, exceptional case or implementation detail; express those in code, types and regression tests instead.

## Code design & self-review

Keep fixes from eroding modularity or inflating complexity:

- **Loose coupling & boundary encapsulation:** Never leak internal wiring types
  onto public exports, and avoid forcing callers to reach through nested fields (Law of Demeter). Expose
  cohesive domain operations on the boundary instead.
- **Composability over control flags:** Avoid boolean control-flag parameters
  or mode-overloaded arguments that branch a function into two unrelated
  behaviors; split into single-purpose composable functions. Legitimate domain
  boolean values (for example `setVisibility(element, false)`) are fine — this
  is review guidance, not a syntactic prohibition.
- **Low complexity & expressivity:** Keep cyclomatic complexity within the
  `pnpm lint` limit (`scripts/complexity.mjs`). Nesting depth and function
  length are advisory warnings (`node scripts/complexity.mjs --warnings`) — do
  not artificially split a cohesive resource lifecycle just to satisfy a
  line-count threshold. Avoid `try/catch` for ordinary validation control flow
  (explicit `try/catch` at filesystem, transaction, and cleanup boundaries is
  fine), and never take shortcuts that weaken invariants (e.g., treating
  shallow `Object.isFrozen` as deep immutability).
- **Reuse before copying:** Before writing a helper, search `src/helpers/` for
  a narrow stateless rule that already does the job. Share common pure domain
  rules rather than copying sibling code, without introducing shared precomputed
  reporting state or view-to-view dependencies (`docs/architecture.md`).
- **Mandatory diff audit:** Before finishing a change, inspect `git diff` from
  the perspective of duplication (including with code outside the diff),
  cyclomatic complexity, expressivity, composability, and loose coupling. Refactor any violation before running the final verification
  gate. Only add or raise a `scripts/complexity-baseline.json` entry with an
  explicit architectural justification in its `reason` field, never merely to
  silence lint.
