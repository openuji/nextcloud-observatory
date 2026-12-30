# Working in this repository

Read [docs/architecture.md](docs/architecture.md) first. It defines the layers,
roles and invariants; code is the reference for everything else.

Functional domain modeling is mandatory. These rules apply at every level, from
package architecture and module boundaries to public contracts and individual
functions. Correct behavior alone is not sufficient if the implementation
weakens the domain model.

## Functional domain modeling

- **Model before implementing.** Identify domain concepts, relationships,
  invariants, valid states and meaningful transitions before implementing behavior.
- **Make invalid states unrepresentable.** Prefer algebraic data types,
  discriminated unions and constrained domain values over optional-field
  combinations, boolean flags and implicit conventions.
- **Composition over orchestration.** Build complex behavior by composing
  cohesive domain operations with explicit input and output contracts.
- **Functional core, imperative shell.** Isolate external I/O, persistence and
  infrastructure from deterministic domain transformations.
- **Purity and immutability.** Pure domain operations accept immutable inputs
  and do not mutate caller-owned data or shared state. Local mutation is
  acceptable when encapsulated within a deterministic operation.
- **Explicit dependencies.** Pass required data and capabilities explicitly.
  Avoid hidden runtime context, shared mutable state and unnecessary callbacks.
- **Explicit ownership.** Every domain decision, invariant and transformation
  has one authoritative owner.
- **Semantic boundaries.** Translate external representations into domain
  values at the boundary. Do not propagate provider-specific or
  transport-specific semantics into unrelated domains.
- **Prefer explicit outcomes.** Represent meaningful absence, failure,
  uncertainty and incomplete evaluation as distinct domain values.
- **Avoid accidental abstraction.** Introduce abstractions around meaningful
  domain concepts or demonstrated composition needs, not speculative reuse.

## Architectural boundaries

- Evidence producers own observations; Observatory owns their interpretation.
- Statistics owns report derivation, not artifact acquisition.
- Views remain independent pure projections.
- Presentation concerns must not leak into finding identity or evaluation semantics.
- Domain rules must not depend on the technology that produced the evidence.

Follow the package ownership and invariants in
[docs/architecture.md](docs/architecture.md).

## Code design

- **Loose coupling and boundary encapsulation.** Never leak internal wiring
  types onto public exports. Avoid forcing callers to reach through nested
  fields to perform domain operations. Expose cohesive operations at the
  appropriate boundary.
- **Composability over control flags.** Avoid boolean control-flag parameters
  or mode-overloaded arguments that branch a function into unrelated
  behaviors. Split them into single-purpose composable functions. Legitimate
  domain boolean values are fine; this is review guidance, not a syntactic
  prohibition.
- **Low complexity and expressivity.** Keep cyclomatic complexity within the
  `pnpm lint` limit (`scripts/complexity.mjs`). Nesting depth and function
  length are advisory warnings (`node scripts/complexity.mjs --warnings`).
  Do not artificially split a cohesive resource lifecycle to satisfy a
  line-count threshold. Avoid `try/catch` for ordinary validation control
  flow; explicit exception handling at filesystem, transaction and cleanup
  boundaries is fine. Never take shortcuts that weaken invariants.
- **Reuse before copying.** Before writing a helper, search `src/helpers/`
  for a narrow stateless rule that already does the job. Share common pure
  domain rules without introducing shared precomputed reporting state or
  view-to-view dependencies.
- **Preserve ownership during refactoring.** When transferring a
  responsibility, remove obsolete flags, wrappers, state and semantics from
  its previous owner. Audit affected callers before changing contracts.

## Documentation

Keep documentation focused on architecture and invariants. Do not add Markdown
that restates APIs, options, file formats or CLI usage: that belongs in code
(types, configuration schemas, JSDoc, `--help`).

Architectural invariants must be single-sentence, implementation-independent
boundary rules. Do not extend an invariant to describe a bug fix, algorithm,
exceptional case or implementation detail; express those in code, types and
regression tests instead.

When changing an invariant, change `docs/architecture.md` and the check that
enforces it in the same commit.

## Mandatory self-review

Before completing any increment, inspect `git diff` and relevant surrounding
code for:

- **Domain correctness:** Are domain alternatives explicit? Can contradictory
  states be represented? Are meaningful outcomes and uncertainties preserved?
- **Boundary integrity:** Does each responsibility have the correct owner?
  Are internal representations and external dependencies encapsulated?
- **Composition:** Can operations be combined without control flags, hidden
  dependencies or shared mutable state?
- **Complexity and expressivity:** Is complexity inherent to the domain or
  introduced by poor modeling? Is the code expressive at both high and low levels?
- **Duplication:** Are existing domain rules reused without creating
  unnecessary coupling?
- **Verification:** Are invariants protected by types, architecture checks
  or focused tests?

Treat violations introduced or exposed by the change as defects, not optional
refactoring opportunities. Keep remediation within the scope of the increment;
report unrelated issues instead of silently expanding the task.

Only add or raise a `scripts/complexity-baseline.json` entry with an explicit
architectural justification in its `reason` field, never merely to silence lint.

## Verification

Run the following after completing the self-review and addressing its findings:

```sh
pnpm build && pnpm typecheck && pnpm lint
```

Run applicable tests and demonstrate the changed behavior. Report any
verification limitations explicitly before handoff.
