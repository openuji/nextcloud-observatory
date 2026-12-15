# Architecture hardening

This implements the accepted [architecture](architecture.md), particularly INV-01, INV-04, INV-08, INV-10 and INV-12. No architectural invariants or dependency versions were changed. The DTCG compiler, component-local structure, SSR-only Vue renderer, shared CSS Module names and production DOM enhancement model are preserved.

## Findings and changes

| Previous gap                                                                                 | Hardening                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Production and fixture configs duplicated rendering/asset settings                           | Both call `config/astro.shared.mjs`; wrappers supply only locations and inventory profile. Regression checks cover static output, official SSR renderer registration, external assets and shared CSS Modules.                                                      |
| Audit knew only one fixture entry and a hardcoded `/enhanced/` route                         | Explicit build profiles declare entries, exact source/module IDs and exact routes. Static/dynamic chunk graphs are checked per entry; permissions from a different entry cannot authorize its modules.                                                             |
| Inert structured SEO data was unconditionally rejected                                       | Explicit route/ID/schema declarations permit a small validated WebSite JSON-LD subset in the document head, using a safe serializer. All other state/data scripts remain rejected.                                                                                 |
| HMR ran only as a manual command                                                             | An independent GitHub `hmr` job runs the existing smoke test after frozen installation and Chromium setup.                                                                                                                                                         |
| Regex import checks missed aliases, side effects, re-exports, relative boundaries and cycles | Existing ESLint core restrictions and installed Vue/Astro/TS parsers enforce imports/globals and extract a resolved source graph. The graph checks runtime direction, naming, private workshop imports, transitive framework dependencies in behaviors and cycles. |
| Production tests required a fixed title and empty body                                       | Generic checks discover every built HTML route, validate raw HTML against its profile, reject unapproved script requests and compare main content with JavaScript disabled. A separate policy-driven check keeps the current scaffold empty.                       |

## Browser policy

`config/browser-policy.mjs` is the review surface. The `site` profile has no executable entries and no JSON-LD declarations. The `fixtures` profile declares the disclosure enhancement on `/enhanced/` and an inert WebSite declaration on `/seo/`. Unknown profiles fail. A route absent from the policy can contain ordinary static content but has **zero permission for executable scripts, JS preloads or structured-data scripts**.

Each executable entry names:

- A unique stable `id`.
- The exact source entry ID, including any Astro script query. This is independent of the generated asset hash.
- Every source module permitted in its static and dynamic dependency closure, including its entry.
- Exact canonical routes on which that entry must appear, once per route.

No wildcard/substr matching approves modules or routes. Each declared route must exist in the build. Missing/duplicate entries, unreferenced chunks, missing graph edges, external imports, unknown facades, cross-entry permission borrowing and malformed metadata fail. Framework client runtimes cannot be approved by adding them to a policy. Every emitted `.js`, `.mjs` or `.cjs` asset must correspond to an inventoried chunk with matching bytes. Module preloads are limited to the closures permitted on that document's route.

An executable `<script>` must be an external module entry approved for that route. Inline executable scripts, alternate script attributes/types, import maps, application-state scripts, executable/data URLs and unapproved embedded documents remain rejected. The audit never strips or rewrites build output.

To add a legitimate enhancement later, keep its DOM initializer next to the owning component, import it from an Astro script only where used, and add its precise entry/module/route declaration to the appropriate profile. Review the emitted inventory and source changes, then run `pnpm verify` and `pnpm test:hmr`. A declaration authorizes the reviewed modules; it is not a general sandbox for arbitrary code inside them.

`pnpm audit:html` explicitly selects profiles:

```sh
node scripts/audit-html.mjs dist .artifacts/site-client.json site
node scripts/audit-html.mjs .test-site .artifacts/fixtures-client.json fixtures
```

The shared config validates profile names before building. The build records the browser environment only; Vue modules used for server rendering are not browser modules. The HTML/graph audit remains a required gate before publishing.

## Structured SEO data

The supported subset is one plain Schema.org WebSite object per declaration, with exactly:

- `@context: 'https://schema.org'` and `@type: 'WebSite'`.
- Nonempty string `name` and an absolute HTTP(S) `url` without embedded credentials.
- Optional nonempty string `description`.

Graphs, arrays, remote/alternate contexts, arbitrary properties, nested objects and other types are rejected. This is a project subset, not a complete JSON-LD or Schema.org validator. Additional SEO types need explicit validation, policy and regression tests; do not broaden script exceptions to add them.

First declare `{ id: 'website', schema: 'WebSite', routes: ['/'] }` in the relevant profile's `jsonLd` array. Then pass the same ID and typed data to `Document`:

```astro
<Document
  title="Example"
  jsonLd={[
    {
      id: 'website',
      data: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Example',
        url: 'https://example.test/',
      },
    },
  ]}
>
  <!-- Your Vue page template -->
</Document>
```

`src/layouts/StructuredData.astro` is the sole raw HTML rendering exception. It calls `serializeStructuredData`, which validates the object and escapes `<`, `>`, `&`, U+2028 and U+2029 before embedding JSON. The audit requires the canonical serializer output and exact head-level script identity, type and declared schema. This also rejects duplicate JSON properties hidden by `JSON.parse`. A `src`, extra attributes, an undeclared route/ID, application-state fields or malformed JSON fails.

Regression tests and the built SEO fixture include a script-termination payload. It round-trips as text inside JSON and creates no executable script or browser script request. The public homepage has no SEO declaration or visible content added by this change.

References: [Schema.org WebSite](https://schema.org/WebSite), [HTML script data blocks](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type).

## Source boundaries

ESLint's existing `no-restricted-imports` rule covers forbidden static imports and re-exports, including renamed, namespace and side-effect imports. Core syntax rules reject CommonJS imports, nonliteral dynamic imports and Vite glob imports that would bypass explicit graph analysis. UI code cannot use browser globals or Vue client lifecycle/mounting APIs; behavior modules cannot import Vue or Astro. Story/test wrappers retain their workshop lifecycle support.

The source checker collects imports using the same installed ESLint Vue/Astro/TypeScript parsers, including Astro frontmatter and embedded scripts. It resolves the configured `@/` alias and relative imports, extensionless module paths, TS imports written with `.js`, directory indexes and re-exports. Unresolved local paths and escapes into tooling/test infrastructure fail closed. Arbitrary new aliases require updating the resolver alongside shared Vite/TS configuration.

Runtime direction follows routes → document layouts → templates → components → shared utilities/tokens. UI cannot import website data modules. Content modules may import a template/component's **types** to construct its view model; type-only imports grant no runtime dependency permission. Cycles, including type-only cycles, fail. Behavior dependencies are also traversed to catch a shared helper importing a framework or UI module.

Each reusable Vue component/template must occupy a globally unique PascalCase directory with a matching `.vue`, `.module.css` and `.stories.ts`; owned optional token/behavior/type/test/fixture filenames match that directory too. The Vue file explicitly imports its CSS Module. No barrels or new central component registries are required.

The graph checks JavaScript/TypeScript module dependencies; token alias cycles remain the token compiler's responsibility. The raw HTML audit and real browser tests remain separate evidence: source checks do not prove build-output compliance on their own.

## Moving from the empty scaffold to content

Keep `/` empty now. When content is introduced, remove `/` from `browserPolicies.site.emptyDocuments` and supply semantic content with one meaningful h1 and main landmark. That list permits the temporary heading exception only for a truly empty main/body; it never grants JavaScript or JSON-LD permission. The separate empty-page browser assertion follows this list, while the general production tests continue to validate every output document and its no-JS content parity.

New static routes need no browser-entry declaration. New executable entries or structured SEO blocks always require their own explicit route policy. Content tests can add domain-specific assertions without changing the generic security checks.

## Verification

The final hardening results are recorded below after executing the commands; GitHub-hosted CI itself has not run locally. Chromium and selected axe checks cover the sample routes/stories; they are not full WCAG certification. The repository-level workspace/lockfile migration observed during this task was concurrent, outside this web hardening, and preserved.

Executed on 15 December 2026 with Node 22.23.5 and pnpm 11.25.0:

| Command/check                    | Actual result                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Passed against the active repository lockfile; no dependency changes requested                                                                           |
| `pnpm verify`                    | Passed the complete sequential gate                                                                                                                      |
| `pnpm check` (inside verify)     | Tokens, Astro/Vue/TS types, zero-warning ESLint, Prettier and source graph/naming checks passed; no Astro diagnostics                                    |
| `pnpm test` (inside verify)      | 101 tests passed across 8 files                                                                                                                          |
| `pnpm build`                     | Passed; one empty production document                                                                                                                    |
| `pnpm build:fixtures`            | Passed; four isolated fixture documents, including SEO                                                                                                   |
| `pnpm build-storybook`           | Passed; existing large documentation/preview chunk warning remains                                                                                       |
| `pnpm audit:html`                | Passed; production has 0 executable assets; fixtures have exactly 1 approved enhancement bundle; declared SEO data passed                                |
| `pnpm test:e2e`                  | 13 Chromium tests passed against served built output, including no-JS parity, inert hostile SEO text, native behavior, theme/class parity and axe checks |
| `pnpm test:hmr`                  | Passed separately; blue → green → original in Astro and Storybook, with no document reloads or server restarts; sample source restored                   |
| `pnpm peers check`               | Passed; no peer dependency issues                                                                                                                        |

No local verification gate remains failing or unrun. The restricted sandbox prevented registry refreshes and native watcher/browser operations; the final frozen install and gates completed with those operations permitted. The GitHub workflow is configured with independent `verify` and `hmr` jobs, but remote execution is not claimed. No commit was created.
