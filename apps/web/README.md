# Nextcloud Observatory web starter

An empty static website, with a Vue component workshop in Storybook. The public homepage contains only the document layout and an empty `<main id="main">`. Sample content stays in Storybook and an isolated SSR test build. Start with **Components / Table** and **Components / List**, then compose them in **Templates / LandingPage**.

Read [AGENTS.md](AGENTS.md) and [architecture.md](docs/architecture.md) before changing the foundation. [BOOTSTRAP.md](BOOTSTRAP.md) defines the bootstrap checks; its public demo pages are intentionally moved to test fixtures to honor the empty-site requirement.

## Setup

Use Node **22.23.5** (`.node-version`) and pnpm **11.25.0**. Activate that Node version using your version manager, then:

```sh
cd apps/web # from the repository root
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm dev:all
```

Astro: <http://127.0.0.1:4321> (intentionally empty). Storybook: <http://127.0.0.1:6006>. Run `pnpm dev` or `pnpm storybook` separately if preferred; the token lock also supports independently started processes. Stop with Ctrl+C; the launcher closes the watcher and both child processes. Astro uses its documented `--ignore-lock` option so it stays in the foreground even when launched by an agent; Storybook uses `--exact-port`.

For Linux CI, install the browser and OS dependencies with `pnpm exec playwright install --with-deps chromium`. Installation needs network access; sample content and verification use local assets after installation. On restricted environments, filesystem watchers, local ports and browser processes need to be permitted.

Pinned core versions: Astro **7.5.1**, official Vue integration **7.1.7**, Vue **3.5.47**, Vite **8.4.3**, Vue Vite plugin **6.1.1**, Storybook **11.0.5**, Vue component metadata **3.3.9**, Style Dictionary **5.8.0**, TypeScript **5.9.3**, Vitest **5.1.2**, Playwright **1.66.0**, ESLint **10.15.0**, Prettier **3.10.3**. All direct web dependencies are exact versions in `package.json`; pnpm uses the repository's active lockfile (currently at the workspace root). Run the web commands below from `apps/web`. The hardening adds no dependencies or workspace packages.

## Commands

| Command                | Purpose                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `pnpm dev`             | Build tokens, watch, start Astro on 4321                                             |
| `pnpm storybook`       | Build tokens, watch, start Storybook on 6006                                         |
| `pnpm dev:all`         | One token watcher, both development servers                                          |
| `pnpm tokens:build`    | Validate and atomically generate token CSS                                           |
| `pnpm tokens:watch`    | Initial build and recursive add/change/delete watch                                  |
| `pnpm check`           | Tokens, Astro/Vue/TS types, ESLint, formatting, source boundaries                    |
| `pnpm format`          | Format authored files                                                                |
| `pnpm test`            | Token graph, writer/watcher, disclosure and architecture unit tests                  |
| `pnpm build`           | Build the empty production site into `dist`                                          |
| `pnpm build:fixtures`  | Build populated SSR fixtures into `.test-site`                                       |
| `pnpm build-storybook` | Build the workshop into `storybook-static`                                           |
| `pnpm audit:html`      | Parse existing production and fixture output; fail if absent or invalid              |
| `pnpm test:e2e`        | Serve existing builds on 4321, 4322 and 6006; run Chromium checks                    |
| `pnpm test:hmr`        | Start both dev servers, verify live token changes and restore source                 |
| `pnpm verify`          | Sequential check, unit tests, both site builds, Storybook, HTML audit, browser tests |

The ports must be free. Browser tests never substitute a dev server for built files. `test:hmr` is a separate development smoke check because it temporarily edits and restores a source token. The root GitHub workflow runs frozen installation and `pnpm verify` with `apps/web` as its working directory. A separate `hmr` job runs `pnpm test:hmr` on its own runner, so temporary token edits never race with the static-build gate.

## Table and List

`src/components/Table` includes default, compact, empty, long-content and custom-cell stories. Supply a visible `caption`, an array of `{ key, label, align? }` columns, and rows with stable unique `id` values. Cells accept strings, numbers, null or undefined. Nullish values render an em dash. The `cell` slot receives `{ row, column, value }`. It uses a real `<table>`, scoped column headers, and a keyboard-focusable horizontal overflow region. Supply at least one column.

`src/components/List` includes unordered, ordered, linked, empty, long-content and custom-item stories. Supply items shaped as `{ id, label, description?, href? }`; use unique stable IDs. Set `ordered` and optionally `start` for a native ordered list. The `item` slot receives `{ item }`. Empty data renders `emptyMessage`. Links remain native anchors.

Both components use the same CSS Modules and DTCG tokens in Storybook and SSR. Edit array/object props in Storybook Controls. Use the Theme toolbar for light/dark. The sample data in `src/data` is deterministic workshop/test data, independent of Storybook. Production imports neither stories nor `.fixtures.ts` modules.

## Add a component

Create `src/components/Example/Example.vue`, `Example.module.css` and `Example.stories.ts`. Use `<script setup lang="ts">`, typed props/slots, semantic HTML and an explicit CSS Module import:

```vue
<script setup lang="ts">
import styles from './Example.module.css';
defineProps<{ title: string }>();
</script>

<template>
  <section :class="styles.root">
    <h2>{{ title }}</h2>
    <slot />
  </section>
</template>
```

Keep component names globally unique. Shared module names combine component, local name and a five-character hash of the project-relative path; they remain identical across machines and both production builds. Stories use CSF, typed `Meta`/`StoryObj` and meaningful variants. Storybook 11 uses server-side `vue-component-meta` by default; only the Storybook config adds its Vue Vite plugin, while Astro gets its plugin from the official integration.

## Tokens and themes

Author `.tokens.json` files in `src/tokens/primitive`, `src/tokens/semantic`, or next to the component/template that owns them. Primitive values use DTCG 2025.10 objects:

```json
{
  "primitive": {
    "size": {
      "example": {
        "$type": "dimension",
        "$value": { "value": 1, "unit": "rem" }
      }
    }
  }
}
```

A semantic token aliases that primitive with `"$value": "{primitive.size.example}"`; a component token aliases a semantic token. Consume `var(--space-md)` or an owned token such as `var(--button-padding)` in CSS. The compiler rejects upward dependencies, private cross-component references, duplicates, missing references, incompatible types, cycles and flattened-name collisions. Design choices including colors, spacing, sizes, line height, font weight, border widths and radii live in tokens. Structural CSS values remain literal. No media thresholds are needed in this starter.

Supported types are sRGB color objects, nonnegative px/rem dimension objects and finite numbers, with whole-token aliases and optional descriptions. Other DTCG features are rejected. See [the token context decision](docs/adr/0001-token-contexts.md) for precise restrictions and the explicitly permitted resolver fallback. Style Dictionary handles resolution and value transforms; a small format preserves the exact CSS alias relationships.

`dark.tokens.json` overrides only existing semantic tokens, preserving their types. Both contexts emit the complete alias chain at the document root. To add a theme, create its semantic override file, register its context in `loadTokens`/`compileContexts`, then extend the root theme types, toolbar and tests. Unknown theme files fail until explicitly registered. This deterministic mapping does not claim DTCG Resolver conformance.

Generation is sorted and deterministic, locked across processes, and atomic. Unchanged content is not rewritten. A failed edit leaves the last valid CSS in place and explicitly reports it as stale; the watcher recovers on the next valid edit. Never edit `src/tokens/generated/tokens.css`. It, build outputs, inventories, caches and test artifacts are gitignored.

## Compose a page and attach behavior

Keep typed view models with a template and content outside its markup. `LandingPage` demonstrates composing Button, Card, Accordion, Table and List, including native navigation and a working form reset. Copy the pattern into a new template when ready. An Astro route imports `Document.astro`, the Vue template and data, then passes props explicitly:

```astro
---
import Document from '@/layouts/Document.astro';
import LandingPage from '@/templates/LandingPage/LandingPage.vue';
import { page } from '../data/page';
---

<Document title={page.title}>
  <LandingPage page={page} />
</Document>
```

The `page` import above represents your authored data module. Keep slots inside Vue composition; the Astro boundary passes props to avoid Astro-to-Vue slot wrappers. `Document` accepts title, description, lang, light/dark theme and an optional `jsonLd` array. Structured SEO data must be explicitly declared by ID, schema and route in `config/browser-policy.mjs`; see [the hardening guide](docs/hardening.md).

Vue is the authoring and server-rendering layer. Vue event bindings do not execute in the delivered site because Vue never mounts there. Use native HTML first. `Disclosure.behavior.ts` demonstrates an optional DOM initializer with idempotent attachment, per-instance Escape handling, focus restoration and cleanup. The Storybook enhanced story attaches that exact function on mount and cleans up on unmount. The enhanced test route imports it through a normal bundled Astro `<script>`; editable controls keep their own Escape handling.

The official integration is configured for SSR only, omitting registration of its optional browser renderer. This prevents unused Vue client assets in the static deliverable. See [the static renderer decision](docs/adr/0002-static-renderer.md). Do not add hydration directives or approve runtime frameworks in the browser policy. Production and fixtures use `config/astro.shared.mjs`; their entry configs vary only build locations and the inventory profile.

## Inspect and verify

Run `pnpm verify` before handing off changes. Open `dist/index.html` directly to inspect the empty document. Use `node scripts/serve-static.mjs dist 4321` to inspect its external CSS in a browser. Populated fixtures are under `.test-site/{index.html,dark/index.html,enhanced/index.html,seo/index.html}`. Do not deploy `.test-site` or Storybook alongside `dist` unintentionally.

The HTML parser audit visits every HTML file, resolves local references and fragments, rejects island/slot wrappers, framework attributes, inline executable scripts, state scripts and unexpected JS preloads, and validates every emitted JS file against its client module inventory and digest. Browser entries have exact module and route declarations; each entry's complete static/dynamic import closure is checked independently. The only inert script exception is explicitly declared, validated and safely serialized JSON-LD. Source checks use the installed ESLint parsers and core import/global rules, plus resolved dependency direction, naming and cycle checks. See [policy details and review findings](docs/hardening.md). Ordinary Vue SSR fragment comments such as `<!--[-->` are harmless markup boundaries; they contain no hydration state.

Actual generated excerpts (class hashes are stable; asset hashes change with content):

```html
<main id="main"></main>
```

```html
<table class="Table_root_fb0c7">
  <caption class="Table_caption_fb0c7">
    Community workspaces
  </caption>
</table>
```

```css
--action-primary: var(--primitive-color-blue);
--button-background: var(--action-primary);
--button-padding: var(--space-md);
--primitive-size-md: 1rem;
```

The full dark root changes `--action-primary` to `var(--primitive-color-blue-light)` and repeats the dependent Button alias. Browser tests verify computed theme colors, visible keyboard focus, native operation with JS disabled, independent disclosures, no browser errors, shared SSR/Storybook classes, component/template smoke rendering, and the actual Storybook theme toolbar. Axe checks cover the sample documents and selected story roots against WCAG A/AA tags through 2.2; this is automated sample coverage, not WCAG certification. The homepage intentionally has no heading because it has no visible content. This exception is explicit in the site policy's `emptyDocuments` list. When adding real content, remove that route from the list; the generic production tests already discover every built route and check meaningful HTML, no-JS content parity and the same browser policy. Adding static content grants no script permissions.

Storybook's documentation/preview bundles can trigger its large-chunk warning; those assets are separate from the website. Upgrade exact versions deliberately, check peers with `pnpm peers check`, and rerun the full gate. No CMS, remote fonts, images, deployment provider or package publishing setup is included.
