# Bootstrap task — implement the working starter

## Assignment

Act as the implementation agent. Read AGENTS.md and architecture.md before making changes. Create a working, minimal, production-ready foundation in the current repository, not a proposal or pseudocode. Preserve existing unrelated files. Use the normative architecture as acceptance criteria; do not silently substitute technologies. Make reasonable implementation decisions within those boundaries and record them in README. If a dependency cannot meet a requirement, identify the limitation, use an explicitly permitted fallback, or report a blocker rather than faking compliance.

## 1. Scaffold

Use one pnpm project, ESM, strict TypeScript and a supported Node LTS release. Verify peer dependencies before selecting versions; pin versions and commit pnpm-lock.yaml. Use the official Astro Vue integration and Vue 3, Storybook Vue/Vite, Style Dictionary, Vitest and Playwright. Use Prettier and suitable ESLint/type-check tooling for Vue, Astro and TS. Prefer the installed versions' documented APIs to outdated snippets. No starter demo dependencies or unrelated frameworks.

Target structure (additional small config/helper/test files are allowed):

```text
.
├── AGENTS.md
├── architecture.md
├── BOOTSTRAP.md
├── README.md
├── package.json
├── pnpm-lock.yaml
├── .gitignore
├── .node-version
├── astro.config.mjs
├── tsconfig.json
├── config/
│   └── vite.shared.ts
├── .storybook/
│   ├── main.ts
│   └── preview.ts
├── scripts/
│   ├── build-tokens.mjs
│   ├── watch-tokens.mjs
│   ├── dev.mjs
│   └── audit-html.mjs
├── src/
│   ├── tokens/
│   │   ├── primitive/
│   │   │   ├── color.tokens.json
│   │   │   └── sizing.tokens.json
│   │   ├── semantic/
│   │   │   ├── color.tokens.json
│   │   │   └── sizing.tokens.json
│   │   ├── themes/
│   │   │   └── dark.tokens.json
│   │   └── generated/
│   │       └── tokens.css             # generated, gitignored
│   ├── styles/
│   │   ├── reset.css
│   │   └── global.css                 # imports generated tokens + reset
│   ├── components/
│   │   ├── Button/
│   │   │   ├── Button.vue
│   │   │   ├── Button.module.css
│   │   │   ├── Button.tokens.json
│   │   │   └── Button.stories.ts
│   │   ├── Card/
│   │   │   ├── Card.vue
│   │   │   ├── Card.module.css
│   │   │   └── Card.stories.ts
│   │   ├── Accordion/
│   │   │   ├── Accordion.vue
│   │   │   ├── Accordion.module.css
│   │   │   └── Accordion.stories.ts
│   │   └── Disclosure/
│   │       ├── Disclosure.vue
│   │       ├── Disclosure.module.css
│   │       ├── Disclosure.behavior.ts
│   │       └── Disclosure.stories.ts
│   ├── templates/
│   │   └── LandingPage/
│   │       ├── LandingPage.vue
│   │       ├── LandingPage.module.css
│   │       ├── LandingPage.stories.ts
│   │       └── LandingPage.fixtures.ts
│   ├── layouts/
│   │   └── Document.astro
│   └── pages/
│       ├── index.astro
│       ├── dark.astro
│       └── enhanced.astro
├── tests/
│   ├── tokens/
│   ├── architecture/
│   └── e2e/
├── docs/adr/
└── .github/workflows/ci.yml          # if GitHub CI is appropriate; otherwise equivalent
```

Keep the project small. Do not implement a component library package or workspace yet. If exact names change, explain why and retain co-location. The starter needs no images, remote fonts, CMS, deployment provider or Figma account.

## 2. Shared configuration

- Configure Astro for static output, official Vue integration, `compressHTML: false`, `build.inlineStylesheets: 'never'`, and disabled development toolbar where supported. Verify against installed version. Do not use any hydration directives.
- Share a pure Vite configuration fragment for `@` alias to src and deterministic readable CSS Module names. Resolve paths from config file location, not the current working directory. Mirror aliases in TS. Use Vite's normal CSS Modules pipeline; avoid duplicate Vue plugins and importing Astro's entire config into Storybook.
- Configure Storybook for `@storybook/vue3-vite` explicitly rather than auto-detecting Astro as its framework. Discover co-located CSF stories under components/templates. Enable autodocs and the supported Vue metadata extraction. Use `viteFinal` or the supported equivalent to merge shared configuration. Import `global.css` in preview and document layout. Provide a light/dark toolbar that sets the preview iframe document root attribute and cleans up when appropriate.
- Verify both tools actually render the same module class names for the same component, including after production builds. Use a single compatible Vite version if feasible; do not force peer-incompatible overrides.

## 3. Token pipeline

Create a small accessible sample palette, spacing, radius and number token. Use DTCG 2025.10 color objects and dimension objects, not legacy hex/string values. Semantic tokens cover surface, text, action, focus, spacing and radius. Button has at least one semantic color alias and spacing alias in its own file. Card/Accordion consume semantic values directly. Use a dark override of semantic color tokens; keep primitive and component token identities unchanged. Document the chosen context resolution and the supported subset.

Implement validation and deterministic compilation with Style Dictionary. Gather sorted base input files including component/template files; exclude generated output and theme files from base globbing. Validate duplicates before merging, and validate fully merged graphs for each context. Use the DTCG resolver if compatible, otherwise use explicit base-plus-theme mapping as permitted by INV-07. Only known semantic paths may be overridden, with the same type. Check token types and structured value ranges/units, aliases, cycles, duplicate paths, layer boundaries, and flattened CSS names. Use `outputReferences` or a tested equivalent. Emit both full root contexts into one generated CSS file, including the dependent alias chain. Add color-scheme declarations via generated or static CSS. Do not use a custom complete DTCG parser when a suitable existing validator can be used; if implementing narrow validation, clearly reject features outside the supported subset.

Unit tests must cover valid structured tokens, dimension serialization, alias preservation, both themes, invalid type/value, unresolved references, cycles, duplicates, forbidden layer references and naming collisions. Build output must be deterministic and write only when content changes. A failed build exits nonzero and does not replace the last valid file. Watch mode reports failure and recovers on the next valid edit. Do not represent the previous file as the current successful build.

Implement a single-writer strategy or cross-process lock around generation; support starting dev servers independently and together. Run token build before any tool that imports generated CSS, including checks/tests that need it. Watch add/change/unlink recursively, ignore generated directories, debounce and queue changes, and clean up child processes on termination. Verify token edits reach both tools through HMR without restarts (document manual verification if not automated). Restore sample edits before finishing.

## 4. Vertical slice

Implement real, minimal components:

| Component | Required behaviour / API | Stories |
| --- | --- | --- |
| Button | Typed variant and disabled props, slot label, native button with explicit type defaulting to button | Primary, secondary, disabled |
| Card | Semantic article (heading level appropriate to page), typed title, default slot or description prop, optional real link | Default, link, long content |
| Accordion | Native details/summary; title prop and content slot; works with JS off | Closed, open, multiple/long content |
| Disclosure | Native details/summary as baseline; optional enhancement adds Escape-to-close and restores focus to summary, scoped to the instance | Default and enhanced keyboard interaction using shared behaviour |
| LandingPage | Typed view model, composes Button, Card and Accordion with native navigation, semantic landmarks | Complete page, alternate content |

Use external CSS Modules in each component and no scoped style blocks. Avoid using the Button component as an anchor without proper native semantics. Use meaningful sample copy, not a complex marketing design. Ensure primary actions have an actual purpose (e.g. form action or link implemented with the correct element); a display-only button specimen is acceptable in Storybook. No browser APIs during Vue SSR.

The Disclosure enhancement should be exported as a function accepting an instance root and returning cleanup; repeated initialization must not duplicate listeners. Storybook uses a story wrapper/lifecycle to attach and detach that exact function, not a Vue-only replica. The enhanced Astro page imports a bundled TS entry point through a normal Astro script; it locates rendered roots and initializes them without mounting Vue. No executable JS on the default or dark page. A progressive-enhancement script is permitted only on the enhanced page. Ensure native disclosure remains usable with JS disabled. Do not make Escape intercept keys in unrelated controls.

Astro Document layout sets lang, charset, viewport, title, optional description, theme and shared global stylesheet import. Use `<!doctype html>` and semantic structure. Index and dark routes use the same LandingPage with typed sample content passed via props; dark uses the root theme attribute. Enhanced route shows at least two Disclosure instances. Keep sample data separate from UI; fixtures may be used for demo data if clearly intentional, but never import stories or Storybook-specific dependencies into production. Prefer a neutral sample data module shared by routes and stories if needed.

## 5. Command contract

Provide these package scripts, using local tools (no `npx latest` during normal use):

| Command | Contract |
| --- | --- |
| `pnpm install --frozen-lockfile` | Reproduce install from committed lockfile |
| `pnpm dev` | Initial token generation, watcher, Astro dev server |
| `pnpm storybook` | Initial token generation, watcher, Storybook dev server |
| `pnpm tokens:build` | Validate and generate tokens once |
| `pnpm tokens:watch` | Watch source tokens, generate on changes |
| `pnpm check` | Token prep as needed, strict Astro/Vue/TS checks, lint, formatting check, architecture source checks |
| `pnpm test` | Vitest unit tests, including token graph and behavior tests |
| `pnpm build` | Token generation + static Astro build in dist/ |
| `pnpm build-storybook` | Token generation + static Storybook build in storybook-static/ |
| `pnpm audit:html` | Validate existing dist/ output; fail if missing |
| `pnpm test:e2e` | Run against served built dist/; no dev server substitution |
| `pnpm verify` | Sequentially run check, test, build, build-storybook, audit:html, test:e2e; nonzero on any failure |

Optionally add `pnpm dev:all` for concurrent development. Document the browser installation command (e.g. `pnpm exec playwright install chromium` and CI OS dependencies). Configure Playwright to serve existing output, fail on missing dist, and use deterministic local ports. CI must install with frozen lockfile and run verification. Do not include generated CSS, build outputs or Playwright artifacts in git. Commit source and lockfile only when requested/allowed by the repository workflow; ensure all necessary files are present even if not committing.

## 6. Acceptance tests — definition of done

Implement executable checks, not just documentation. Build files are the authoritative production artifact.

| ID | Check | Pass condition |
| --- | --- | --- |
| A01 | Clean checkout | Install and verify work without pre-existing generated files. |
| A02 | Source boundaries | No hydration/server directives, forbidden imports, production story imports or Vue client mounting; source check includes templates and behavior. |
| A03 | Static files | dist contains index, dark and enhanced HTML with meaningful headings/content, semantic markup and real links. |
| A04 | No hydration metadata | Parse every built HTML file; no astro-island, astro-slot/astro-static-slot, hydration metadata or unexpected state scripts; inspect exact tags emitted by installed integration. Allow ordinary SSR comments, semantic data attributes and explicitly declared SEO JSON-LD only. |
| A05 | JS policy | Index/dark have no executable scripts or JS preloads; enhanced permits only audited enhancement entry and its dependencies. Check client module graph/build manifest (e.g. Vite/Rollup plugin recording client chunk module IDs) for Vue/runtime/hydration modules. Audit script URLs and imported chunks against the inventory, not arbitrary name substrings. |
| A06 | CSS and HTML readability | External stylesheet links resolve locally; no unnecessary inline stylesheets; readable CSS Module names match shared config; no framework scope attributes. Real rendered components receive CSS. |
| A07 | No-JS functionality | Browser context with JS disabled shows complete content, working links and native details/summary on all pages. |
| A08 | Enhancement | Two Disclosure instances remain independent; keyboard Escape closes correct one, restores focus; reinitialization and cleanup unit-tested; no browser console errors. |
| A09 | Theme | Browser computed styles differ as expected for light/dark, including component alias and contrast. Test Storybook theme toolbar and equivalent production states. |
| A10 | Storybook | Builds successfully, contains all component/template stories, renders with shared classes/tokens; smoke-test at least Button, LandingPage and enhanced Disclosure in built Storybook (using second Playwright server or dedicated test command included in verify). |
| A11 | Token graph | Tests verify valid and invalid fixtures, stable CSS output and correct alias resolution in both themes. |
| A12 | Accessibility | Keyboard access, focus, meaningful labels, heading/landmark sanity and automated axe checks on sample routes/stories; report scope, not full WCAG certification. |
| A13 | DX | Dev commands start from no generated CSS; token add/change/delete triggers regeneration, both servers reflect valid changes without restart, invalid changes report errors. Automate watcher integration tests where practical; document and actually perform live HMR smoke test when environment permits. |

For A05, distinguish browser bundles from server-side modules used during build: Vue is expected on the build/Storybook side, forbidden only in production browser execution. If tooling adds empty placeholder scripts, configure them away or explain any unavoidable output as an unresolved acceptance failure. Do not strip scripts blindly. Audit nested static routes and all local asset references, not just index.html. Use parser-based checks with explicit allowed exceptions, and test the audit against deliberately invalid sample HTML so failures are meaningful.

## 7. README and handoff

README must explain setup, commands, how to add a component, how to add and alias a DTCG token, how to add a theme, how to compose a page and attach behavior, and how to inspect dist/ and run verification. Explain why Vue event bindings are not a production behavior solution, and why static output can contain harmless fragment comments but must not contain hydration state. Record exact versions, supported token subset/resolver fallback, generated files and any documented implementation choices. Link AGENTS.md and architecture.md. Keep an ADR only for nontrivial decisions, especially a permitted token resolver fallback.

End with a concise implementation report:

- Files created and significant choices.
- Exact toolchain versions and how to run both development environments.
- Executed checks with real pass/fail results, plus manual HMR evidence if performed.
- Example of actual generated HTML and generated CSS from the build.
- Any remaining issues, environment blockers, deviations, unrun tests and proposed next steps.

Do not declare success if a mandatory acceptance check fails or could not be verified. No architecture changes without explicit approval. The deliverable is the working boilerplate plus this documentation, not just a description of it.
