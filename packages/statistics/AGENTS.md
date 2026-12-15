# Statistics implementation rules


- Optimize for human comprehension and composability. Express reporting as explicit selection, join, attribution, grouping, correlation and projection of typed collections.
- Use a functional core and imperative I/O shell. Pure domain functions take explicit readonly inputs and return their results. Do not mutate caller-owned data or share mutable accumulators across stages.
- Prefer native collection operations and named intermediate values. Use ordinary functions; avoid generic pipeline frameworks, nested callback chains, clever point-free code and forced currying. Local loops and Maps are appropriate when they express validation, lookup construction or ordered effects more clearly.
- Normalize and index once where needed; reuse resolved facts instead of repeatedly traversing the entire dataset. Preserve ordered traces, reject conflicting identities, and never deduplicate distinct evidence.
- Keep semantic finding correlation, observation identity, experience attribution and verification distinct. Correlate findings once and reuse them in every projection. Never infer a pass or defect from missing evidence or ticket state.
- Keep functions focused on one domain transformation. Extract named rules, not mechanical one-line wrappers. Add modules or dependencies only for an actual readability or reuse benefit; new dependencies require approval.
- Refactoring must preserve contracts, IDs, canonical output, diagnostics and existing tests. Do not weaken tests or introduce new reporting abstractions as part of a refactor.
- Run `pnpm check:stats`, `pnpm test:stats`, and `pnpm stats:mock` from the root; report failures and unrun checks accurately.
