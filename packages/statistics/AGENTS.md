# Statistics implementation rules


- Optimize for human comprehension and composability. Express reporting as explicit selection, join, attribution, grouping, correlation and projection of typed collections.
- Use a functional core and imperative I/O shell. Pure domain functions take explicit readonly inputs and return their results. Do not mutate caller-owned data or share mutable accumulators across stages.
- Prefer native collection operations and named intermediate values. Use ordinary functions; avoid generic pipeline frameworks, nested callback chains, clever point-free code and forced currying. Local loops and Maps are appropriate when they express validation, lookup construction or ordered effects more clearly.
- Normalize and index once where needed; reuse resolved facts instead of repeatedly traversing the entire dataset. Preserve ordered traces, reject conflicting identities, and never deduplicate distinct evidence.
- Keep semantic finding correlation, observation identity, experience attribution and verification distinct. Correlate findings once and reuse them in every projection. Never infer a pass or defect from missing evidence or ticket state.
- Keep functions focused on one domain transformation. Extract named rules, not mechanical one-line wrappers. Add modules or dependencies only for an actual readability or reuse benefit; new dependencies require approval.
- Refactoring must preserve contracts, IDs, canonical output, diagnostics and existing tests. Do not weaken tests or introduce new reporting abstractions as part of a refactor.
- Run `pnpm check:stats`, `pnpm test:stats`, and `pnpm stats:mock` from the root; report failures and unrun checks accurately.

## Reporting data architecture

- Read [README.md](README.md) before changing the statistics pipeline. The MVP's reporting semantics and output contracts are authoritative.
- Prefer explicit, composable domain data transformations over broad shared contexts. A function's arguments and return type must describe its actual data dependencies. Do not pass an entire prepared input or report dataset merely to use one of its fields.
- Resolve observation provenance, experience membership and semantic candidate identity once. Keep the resolved facts together; distinguish actual observations from planned verification gaps and from finding identities.
- Establish finding identities before any projection. Experience matrix, findings list and finding details consume common facts; one projection must not depend on another projection's rendered document. The list and detail share a single summary calculation.
- Calculate finding membership, evaluation availability and journey membership independently. Join these relations only when projecting the experience matrix.
- Keep report selection separate from execution view construction. Build the selected execution indexes once and pass only the relations each calculation uses.
- Group related inputs by responsibility, such as attribution rules, experience axes or finding evidence. Do not combine these groups into a shared context merely to shorten signatures.
- Build availability facts per cell, then evaluate planned, reached and verified evidence to identify what is missing. Keep check satisfaction separate from the usable evidence attributed to that cell.
- Keep indices local to a coherent responsibility and reuse them. Do not hide global access behind a generic context, services object or lookup API. Use finite readonly collections and ordinary named functions; no generic pipeline/query framework.
- Refactor the data dependencies, not just syntax or function count. Do not create additional domain models, stages or intermediate containers without a concrete readability benefit. Keep imperative validation and I/O where clearer.
- Preserve all MVP semantics, canonical output, IDs, diagnostics and evidence. Run existing checks and tests, compare baseline output, and keep the README diagram aligned with actual code.
