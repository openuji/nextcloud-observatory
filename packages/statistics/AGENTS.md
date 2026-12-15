# Statistics implementation rules

- Optimize for human comprehension and composability. Express reporting as explicit selection, join, attribution, grouping, correlation and projection of typed collections.
- Use a functional core and imperative I/O shell. Pure domain functions take explicit readonly inputs and return their results. Do not mutate caller-owned data or share mutable accumulators across stages.
- Prefer native collection operations and named intermediate values. Use ordinary functions; avoid generic pipeline frameworks, nested callback chains, clever point-free code and forced currying. Local loops and Maps are appropriate when they express validation, lookup construction or ordered effects more clearly.
- Normalize and index once where needed; reuse resolved facts instead of repeatedly traversing the entire dataset. Preserve ordered traces, reject conflicting identities, and never deduplicate distinct evidence.
- Keep semantic finding correlation, observation identity, experience attribution and verification distinct. Correlate findings once and reuse them in every projection. Never infer a pass or defect from missing evidence or ticket state.
- Keep functions focused on one domain transformation. Extract named rules, not mechanical one-line wrappers. Add modules or dependencies only for an actual readability or reuse benefit; new dependencies require approval.
- Preserve reporting semantics, diagnostics and independent regression expectations. Intentional schema/correlation changes require explicit versions, a documented consumer/ID migration decision and new literal canonical revisions after semantic verification; never weaken assertions to accept arbitrary output.
- Run `pnpm check:stats`, `pnpm test:stats`, and `pnpm stats:mock` from the root; report failures and unrun checks accurately.

## Reporting data architecture

- Read [README.md](README.md) before changing the statistics pipeline. The MVP's reporting semantics and output contracts are authoritative.
- Prefer explicit, composable domain data transformations over broad shared contexts. A function's arguments and return type must describe its actual data dependencies. Do not pass an entire prepared input or report dataset merely to use one of its fields.
- Resolve observation provenance, experience membership and semantic subject identity once. Keep the resolved facts together; distinguish actual observations from planned verification gaps and from finding identities.
- Establish finding identities before any projection. Experience matrix, findings list and finding details consume common facts; one projection must not depend on another projection's rendered document. The list and detail share a single summary calculation.
- Calculate finding membership, evaluation availability and journey membership independently. Join these relations only when projecting the experience matrix.
- Keep report selection separate from execution view construction. Build the selected execution indexes once and pass only the relations each calculation uses.
- Group related inputs by responsibility, such as attribution rules, experience report scope or finding evidence. Do not combine these groups into a shared context merely to shorten signatures.
- Build availability facts per cell, then evaluate planned, reached and verified evidence to identify what is missing. Keep check satisfaction separate from the usable evidence attributed to that cell.
- Keep indices local to a coherent responsibility and reuse them. Do not hide global access behind a generic context, services object or lookup API. Use finite readonly collections and ordinary named functions; no generic pipeline/query framework.
- Refactor the data dependencies, not just syntax or function count. Do not create additional domain models, stages or intermediate containers without a concrete readability benefit. Keep imperative validation and I/O where clearer.
- Preserve MVP calculations, planned/reached/verified availability and projection independence. Run existing checks and tests, compare independent semantic expectations, and keep the README diagram aligned with actual code.

## Source identities and reporting domain

- Use established journey-mesh terminology and source identities for executions, checks, observers and provenance. Observatory-owned terms describe evaluation rounds, planned executions, experiences, findings and projections. Prefer expressive domain names.
- Resolver policies control path selection, check kinds describe planned obligations, and responsible observers/audits establish actual evidence. Never derive finding identity from resolver policy, provider alias, input-mode name, descriptive requirement text or WCAG labels.
- Correlate known checks and audit rules through explicit source-specific `FindingSubject` unions and ordinary functions. Keep observation identity distinct from finding identity. Do not add a parallel method/requirement taxonomy, generic semantic roles/context dictionary or registry for hypothetical checks.
- Preserve source cardinality, actual modality and attempt/fallback provenance. One check has one result per execution; exact ingestion duplicates deduplicate and conflicting results reject. Unknown facts remain unknown. Do not manufacture checks, targets, results or passes. A failed operation is not a failed focus check; scan completion is not a target pass.
- Mark synthetic-only normalized facts explicitly and document real adapter gaps. Preserve original source references and evidence. Read the README's source boundary before changing extraction or attribution. Any identity/schema change must retain independent semantic and publication regression tests.
