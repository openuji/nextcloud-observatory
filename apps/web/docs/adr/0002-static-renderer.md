# Register the official Vue renderer for SSR only

Status: implementation of INV-01; no architecture exception.

Astro 7.5.1 includes registered renderer client entry points in its client build even when no page hydrates a component. An unused renderer bundle would place Vue runtime files in the static deliverable.

`config/static-vue.mjs` delegates compilation and server rendering to the official `@astrojs/vue` integration. It wraps the integration's `addRenderer` callback and omits the optional `clientEntrypoint` registration. The official Vite compiler and SSR renderer remain in use. No scripts or generated HTML are stripped, replaced or stubbed. Hydration is deliberately unavailable in this project. A source gate rejects hydration directives, and a client-environment Vite plugin records every emitted browser chunk, its module IDs, imports and content digest. The output audit rejects any client module outside the explicit route-scoped policy in `config/browser-policy.mjs`, including each entry's static and dynamic import closure. The production policy defaults to no entries; the fixture profile declares the disclosure enhancement.

Astro 7's build setup hook configures multiple Vite environments together. The inventory plugin uses `applyToEnvironment` to run only in `client`; it does not mistake Vue modules used for server rendering for browser code. `assetsInlineLimit: 0` keeps the enhancement external and independently auditable. This supplements `inlineStylesheets: 'never'`.

The public route remains empty at the user's request. Populated light, dark and enhanced documents are built from `tests/site` into `.test-site`, never into `dist`. They exercise the same source components, document layout, tokens and shared Astro configuration factory. A fourth SEO fixture exercises declared, inert JSON-LD. Storybook is a separate workshop and may include Vue and its own documentation runtime.

On an Astro or integration upgrade, run the full gate and review these hooks and emitted module IDs; do not broaden the inventory or strip output to hide an unexpected runtime.
