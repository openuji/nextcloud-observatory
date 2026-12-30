# Statistics architecture

The package derives three views from evidence and authored definitions: which
experiences were evaluated, which problems were found, and what is known about
each problem.

## Layers

- **Inputs** (`src/evidence.ts`, `src/authored.ts`): the domain values the
  views start from, and their validation.
- **Rules** (`src/helpers/`): narrow pure domain rules shared by views.
- **Views** (`src/views/`): three pure projections, each owning its output type.
- **Shell** (`src/cli.ts`): reads the inputs and writes the views.

`dummy/` holds synthetic input and the views generated from it.

## Invariants

1. There are exactly three views, and none depends on another.
2. Every view starts from the evidence itself, never from reporting state prepared for several views.
3. Only the shell performs input and output, and nothing reads the system clock.
4. Evidence describes what was declared, performed and observed, and never mentions experiences, findings or views.
5. The Observatory authors experiences and issue links independently of evidence.
6. How far an execution got and what it observed are independent facts.
7. A check occurrence is identified by its round, release, case and declaration.
8. Coverage is derived from declared checks and their results, never stated.
9. Missing evidence is never presented as the absence of findings.
10. Finding identity depends on what was checked and the interaction that was performed, not on labels, releases or requested settings.
11. A finding is resolved in a release only when every occurrence that failed was performed again in the same way and passed.
12. Functions stay within the enforced complexity limit.
