# Agent instructions

## Required reading

Before planning, editing, generating code or introducing dependencies, read [architecture.md](./docs/architecture.md) in full. Its numbered invariants are mandatory for all changes.

## Project intent

Build an HTML-first, component-driven static website. Vue is the component and template language; Storybook is the component workshop; Astro is the static document renderer. DTCG JSON is the source of truth for design tokens. Browser behaviour is native HTML/CSS or progressively enhanced TypeScript, not Vue hydration.

## Non-negotiable rules

- Do not use `client:*` or `server:defer` directives, introduce hydration, ship a Vue runtime to the website, or serialize application state into the delivered documents.
- Keep components and page templates framework-portable: no Astro imports or website data fetching inside them. Co-locate `.vue`, `.module.css`, `.stories.ts`, and optional `.tokens.json` / `.behavior.ts` files.
- Use typed props, slots and semantic HTML. Import CSS Modules explicitly. Use DTCG tokens for design values; never edit generated tokens by hand.
- Share the actual styles, fixtures where appropriate, and behaviour modules between Storybook and production. Do not mock a Vue-only production interaction in a story.
- Prefer native platform capabilities, accessible markup and small dependencies. Do not introduce a UI framework, state store, SPA router or CSS-in-JS.
- Treat build output as a public deliverable: check raw HTML and actual browser behaviour, not only Storybook or dev-server output.

## Working protocol

1. Inspect the repository; preserve unrelated changes and existing conventions that do not conflict with the architecture.
2. Implement the smallest coherent change and update stories, tokens and tests where relevant.
3. Run the relevant commands from README and, before declaring completion, `pnpm verify` (once bootstrapped). Report exact checks and any failures or unrun checks. Never claim a build or test passed without executing it.
4. If a requirement conflicts with an invariant, stop that part, explain the conflict and propose an ADR with trade-offs. Do not weaken tests or change an invariant to make a task pass. Architecture changes require explicit maintainer approval.
5. Keep this file short. Record enduring decisions in architecture.md; record approved exceptions in docs/adr/. Keep temporary tasks in separate files.

## Commands after bootstrap

`pnpm dev` — Astro; `pnpm storybook` — component workshop; `pnpm tokens:build` — generate CSS; `pnpm check` — static checks; `pnpm test` — unit tests; `pnpm build` — static site; `pnpm build-storybook` — workshop build; `pnpm test:e2e` — built-site tests; `pnpm verify` — full gate.
