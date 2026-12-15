# Bootstrap verification

Verified locally on 15 December 2026 using Node 22.23.5 and pnpm 11.25.0.

The public site is an empty document layout. Table and List have typed props, typed customization slots, semantic HTML, CSS Modules, light/dark styling, editable Storybook controls, and default/empty/long-content/custom-rendering stories. The starter also includes Button, Card, Accordion, progressively enhanced Disclosure, and an example composed LandingPage template. Populated SSR demonstrations are isolated in `.test-site`, outside the public `dist` build.

Significant files: `src/components/{Table,List}`, `src/templates/LandingPage`, `src/layouts/Document.astro`, `config/vite.shared.ts`, the locked token compiler/watcher in `scripts`, the parser-based HTML audit, `tests`, the pinned package/lockfile, and the repository-root `.github/workflows/web.yml`. Existing specifications and instruction files were preserved. No Git repository was present, so no commit was made.

Exact core versions: Astro 7.5.1, official Vue integration 7.1.7, Vue 3.5.47, Vite 8.4.3, Storybook 11.0.5, Style Dictionary 5.8.0, TypeScript 5.9.3, Vitest 5.1.2 and Playwright 1.66.0. See [README](../README.md) and `package.json` for the remaining pinned tools. Run `pnpm dev:all` from `apps/web` for the empty site at <http://127.0.0.1:4321> and workshop at <http://127.0.0.1:6006>; each also has a separate command.

Executed results:

| Check                                                                                                                 | Result                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Fresh dependency installation with `pnpm install --frozen-lockfile` after deleting node_modules and generated outputs | Pass; lockfile unchanged                                                                                       |
| `pnpm verify` from absent generated CSS and build output                                                              | Pass                                                                                                           |
| Astro, Vue and TypeScript checks                                                                                      | Pass; no diagnostics                                                                                           |
| ESLint with zero permitted warnings, Prettier, architecture source checks                                             | Pass                                                                                                           |
| Vitest token graph, JSON duplicates, concurrent writer, watcher recovery, HTML/source guards, disclosure cleanup      | 53 tests passed                                                                                                |
| Production and populated SSR fixture builds                                                                           | Pass; 1 production page and 3 isolated fixture pages                                                           |
| Storybook production build and component metadata extraction                                                          | Pass; all 7 components/templates indexed with docgen output                                                    |
| HTML/asset/client-module inventory audits                                                                             | Pass; production has 0 scripts, fixtures have 1 audited enhancement bundle                                     |
| Chromium against all three served static outputs                                                                      | 11 tests passed, including JS-disabled operation, theme toolbar, class parity, focus, disclosure and axe scans |
| `pnpm test:hmr` with both development servers                                                                         | Pass; action color changed blue → green → original in both tools without reloads or restarts; source restored  |

Actual output examples:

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

The dark root repeats the alias chain and changes the action alias to `--primitive-color-blue-light`. Full contexts and harmless Vue SSR fragment comments are preserved.

The documented context mapping is the permitted DTCG Resolver fallback; the official integration is configured for SSR only to avoid unused Vue browser assets. These choices preserve the architecture and are explained in the two [decision records](adr/0001-token-contexts.md). The public demo routes described in BOOTSTRAP were moved into isolated fixtures to honor the requested empty site.

No mandatory local checks remain failing or unrun. Watchers, local servers and Chromium required execution outside the restricted sandbox. Storybook reports a large documentation/preview chunk warning; these assets are separate from the website. GitHub-hosted CI itself has not run, and browser coverage is Chromium only. Automated accessibility results cover these samples and selected story roots, not full WCAG certification.
