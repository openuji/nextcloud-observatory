# Architecture — HTML-first component system

Status: normative baseline. The words MUST, MUST NOT and SHOULD express project requirements, prohibitions and defaults respectively. An exception to a MUST requires an approved ADR and an explicit amendment of the affected invariant. This document governs the project after bootstrap, too.

## 1. Purpose and boundaries

Create a traditional, statically delivered website with a modern component authoring experience. The website is not a Vue application. Storybook is a separate development application and may run Vue in the browser; this permission does not extend to the website build.

```text
 DTCG JSON ── token compiler ── generated CSS custom properties
                                      │
                     Vue SFCs + CSS Modules + optional DOM behaviours
                              │                         │
                    Storybook / Vite             Astro / Vue SSR
                      development                      │
                                               static HTML + CSS
                                               + optional TS bundles
```

Dependencies flow from Astro routes/document layouts to Vue page templates to reusable Vue components to shared utilities/tokens. Higher-level components may compose lower-level components; no reverse imports or circular dependencies. Components do not depend on templates. Story files and fixtures never enter the production import graph. Framework-independent behaviour modules operate on the DOM and do not import Vue or Astro.

## 2. Invariants

### INV-01 — Static delivery, no hydration

Astro MUST emit static files using `output: 'static'` and official Vue integration. Pages, including dynamic routes, MUST be resolved at build time. Do not use client hydration directives, custom hydration mechanisms, server islands, SSR adapters, SPA routing or runtime application state stores. Production MUST NOT deliver Vue runtime code, hydration bootloaders, framework state snapshots, serialized component props or island wrappers. No JS is necessary to read content or navigate ordinary links. Structured data for SEO is not application state and is allowed; declare it explicitly.

### INV-02 — HTML is a first-class artifact

The raw HTML response MUST contain complete semantic content, meaningful DOM and readable class names without requiring JS or a framework inspector. Disable HTML compression and inline stylesheet generation. Avoid Vue scoped styles, Astro scoped styles for shared UI, opaque generated IDs used for styling, and artificial component boundary elements. Prefer props-only calls at the Astro-to-Vue boundary and compose slots inside Vue; Astro-to-Vue slots can introduce framework slot wrappers and must be tested if used. Do not indiscriminately strip comments, wrappers, scripts or whitespace from generated HTML; legitimate SSR fragment comments are allowed. A formatter is optional, only if proven not to alter whitespace-sensitive content, DOM meaning or script/style integrity. Source readability is distinct from pretty indentation.

### INV-03 — Vue is the markup and composition layer

Use Vue 3 single-file components with `<script setup lang="ts">`, typed props, slots and CSS Module imports. Build-time computation and conditions are fine. Production components MUST render correctly through Vue SSR without browser globals, DOM reads, random values or time-dependent output unless supplied as explicit build data. Do not depend on `onMounted`, `v-model`, Vue events, reactivity or client-side watchers for production behaviour. Vue internals in Storybook do not change this contract. No Astro imports, router dependencies, global application state, HTTP fetches or CMS access in reusable UI. Prefer stable deterministic IDs passed by props when needed for accessible relationships.

### INV-04 — Component locality

Each component/template has a PascalCase directory and matching filenames:

```text
Button/
  Button.vue
  Button.module.css
  Button.stories.ts
  Button.tokens.json       # optional, if a component token API is useful
  Button.behavior.ts       # optional, only for DOM enhancement
  Button.test.ts           # optional, focused tests
  Button.types.ts          # optional, shared/complex types
```

Use the same convention for page templates. No mandatory barrel files or separate central story directories. Avoid premature abstraction. Import directly from the owning directory. Keep shared global utilities small and purposeful.

### INV-05 — CSS is native and locally scoped

Use external `.module.css` files imported by Vue. Do not add preprocessors, utility CSS frameworks or runtime CSS-in-JS by default. Share one Vite CSS Modules naming configuration across Astro and Storybook. Output readable, deterministic names such as `Button_root` or `Button_root_a12bc`; use a short stable hash of a normalized repository-relative path if needed for uniqueness (not an absolute machine path, mode or CSS contents). Fail on collisions or enforce globally unique component names. Ensure CSS is emitted and loaded by both build targets. Global CSS is reserved for reset, token imports, base typography, document rules and truly global utilities. Use CSS custom properties for design decisions, logical properties, responsive CSS and native states. Literal structural CSS values (e.g. `display: grid`, `0`, `100%`, `1fr`) are not design tokens. Media/container query thresholds may need a documented static value or build-time transformation because CSS variables cannot generally be used as query thresholds.

### INV-06 — DTCG is the design-token source of truth

Use the DTCG 2025.10 Format and Color modules. Token files use `.tokens.json`, `$type`, `$value`, optional `$description`, typed structured values and aliases; no proprietary authoring syntax. Primitive tokens contain literal design values, semantic tokens refer to primitives (or other semantic tokens without cycles), optional component tokens refer to semantic tokens (or other component tokens without cycles); no dependencies upwards or from one component's private token set to another. Components consume semantic or their own component tokens, not raw palette values. Component tokens are useful for independently configurable component choices, not a mandatory extra layer. All definitions compile into stable kebab-case CSS custom properties, with compatible references preserved as `var(--...)`. If a transformation requires resolution, document the exception. Generated CSS is never edited manually.

Use Style Dictionary with a verified release supporting the required structured DTCG types. Support only the initial subset actually validated: colors in sRGB, dimensions in px/rem, and numbers; aliases must work for all supported types. Add additional types with fixtures and compiler tests. Fail on unsupported types, malformed values, missing references, cycles, duplicate token paths (except explicit theme overrides), incompatible alias types, forbidden layer dependencies and generated name collisions. Project restrictions are a supported subset, not a claim of implementing every DTCG feature.

### INV-07 — Themes are CSS contexts

Ship light and dark sample contexts defined in DTCG files. Use `:root` as the light default and `:root[data-theme="dark"]` for dark; set appropriate `color-scheme` and permit an explicit `data-theme="light"`. Set the attribute at the document root in both Storybook's preview iframe and Astro. Generate the complete alias chain at the theme root (or equivalent correct declarations), so dependent component custom properties resolve against overridden values. Do not rely on overriding inherited aliases in a descendant scope. Theme variants use explicit deterministic merging; token types remain unchanged. Theme resolution SHOULD use the DTCG 2025.10 Resolver module when the installed tooling supports it. For bootstrap a clearly documented, small deterministic build-time context mapping is acceptable if resolver support is incomplete; do not describe that fallback as a conformant resolver. Theme switching in Storybook may use its toolbar; production need not ship a theme switcher. CSS themes do not require Vue rerendering.

### INV-08 — Progressive enhancement

Native HTML and CSS are first choice (`details`, form controls, links, etc.). Optional component-local TypeScript can enhance already-rendered DOM using explicit `data-*` behaviour hooks; hooks are not a state dump or styling dependency. Behaviours MUST be idempotent and safe with multiple instances, support cleanup, avoid global selectors that affect unrelated components, handle keyboard/focus as appropriate, and be imported only where used. A behaviour initializer should accept a root and return a cleanup function; run only in the browser. Stories must exercise the same implementation with correct mount/unmount handling. No inline event attributes, framework-only event handlers, or JS-required core navigation. A static page without enhancements should ship no executable JS by default.

### INV-09 — Storybook is the workshop, not a second UI implementation

Use `@storybook/vue3-vite` and CSF stories for each reusable component and page template. Autodocs, typed controls and meaningful variants are expected; use Vue component metadata extraction supported by the installed version. Load the same global CSS, token output, aliases and CSS module config as Astro. Storybook may use Vue lifecycle hooks in story wrappers to attach/detach DOM enhancement; the actual behaviour remains shared. Include real default, alternate, disabled, edge and interactive states where applicable. Stories are deterministic and work without external APIs. Production output is separately tested because Storybook's client rendering is not proof of SSR parity.

### INV-10 — Astro is infrastructure

Astro owns routes, content/data loading, SEO/head metadata, static generation, document layout, asset processing and optional browser entry points. It does not own reusable UI markup or presentation logic. Document layout imports shared global CSS. Pass plain typed view models into Vue via Astro prop spread, not `v-bind`. Do not introduce alternate Astro UI copies or Astro-specific dependencies into templates. Use real hrefs and semantic document structure.

### INV-11 — Predictable developer experience

One package and one lockfile initially, strict TypeScript, one shared Vite config fragment for aliases and CSS modules. Use pnpm and a supported Node LTS release compatible with the selected Astro, Storybook, Vite and Style Dictionary versions. Pin toolchain versions and document them. Each dev command builds tokens before starting and watches token add/change/delete events; changes propagate through generated CSS HMR in both tools. Debounce/serialize writes and use atomic replacement or a safe equivalent; no concurrent writers or infinite watch loops. A shared watcher/lock strategy must allow Astro and Storybook to run simultaneously. Report invalid token edits clearly; do not silently publish stale output as a successful build. Generated artifacts are ignored by git and regenerated on clean builds. No network dependence after installation for sample content or tests.

### INV-12 — Enforce the architecture

CI MUST run static/type checks, token tests, both builds, HTML audit and real built-site browser tests. Tests must include source-level forbidden directive/import checks and output checks for actual static content, forbidden wrappers/metadata, no Vue client runtime, no unwanted executable scripts, CSS linkage and theme/behaviour parity. Use a parser for HTML checks, not blanket regex replacement. Inspect browser network/module graph and explicit entry points; searching for the string `vue` in minified JS alone cannot prove absence. All checks fail on violations, not merely log warnings. Do not weaken checks for convenience.

### INV-13 — Accessibility, security and performance

Target WCAG 2.2 AA in authored components; automated checks are useful but not a conformance claim. Use semantic landmarks, proper heading order, labels, accessible names, keyboard support, visible focus, adequate contrast and reduced-motion handling. Escape content by default; no unsanitized `v-html` or `set:html`. No secrets in HTML, token files or client bundles. Keep assets local in the starter, avoid needless scripts and dependencies, and separate Storybook deployment/output from the website.

## 3. Token example (authoring contract)

```json
{
  "color": {
    "$type": "color",
    "blue": {
      "500": {
        "$value": {
          "colorSpace": "srgb",
          "components": [0.145098, 0.388235, 0.921569],
          "hex": "#2563eb"
        }
      }
    },
    "action": {
      "primary": { "$value": "{color.blue.500}" }
    }
  },
  "button": {
    "background": { "$type": "color", "$value": "{color.action.primary}" },
    "padding": {
      "$type": "dimension",
      "$value": { "value": 1, "unit": "rem" }
    }
  }
}
```

Illustrative only: split by layer in real files and make the component padding reference a semantic spacing token. Expected CSS naming/relationships:

```css
:root {
  --color-blue-500: #2563eb;
  --color-action-primary: var(--color-blue-500);
  --button-background: var(--color-action-primary);
  --button-padding: 1rem;
}
```

Equivalent valid CSS color serialization is acceptable; exact alias relationships are part of the contract.

## 4. Decision record and scope

No monorepo, published npm package, CMS, deployment vendor, Figma synchronization, SPA, hydrated widget or generalized token management UI is required for bootstrap. Introducing these later requires a concrete need; architectural changes follow the ADR process.

## 5. Upstream references

- [Astro framework components](https://docs.astro.build/en/guides/framework-components/)
- [Astro configuration](https://docs.astro.build/en/reference/configuration-reference/)
- [Astro directives](https://docs.astro.build/en/reference/directives-reference/)
- [Storybook Vue/Vite](https://storybook.js.org/docs/get-started/frameworks/vue3-vite)
- [Storybook Vite builder](https://storybook.js.org/docs/builders/vite)
- [DTCG 2025.10](https://www.designtokens.org/tr/2025.10/)
- [Style Dictionary DTCG](https://styledictionary.com/info/dtcg/) and [formats](https://styledictionary.com/reference/hooks/formats/)

Use version-matched documentation for implementation details. Upstream APIs may evolve; these invariants describe outcomes rather than permanently pinning configuration syntax.
