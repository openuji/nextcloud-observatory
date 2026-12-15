# Deterministic token contexts

Status: permitted bootstrap implementation under INV-07; no architecture exception.

Style Dictionary 5.8.0 supports the structured sRGB color and px/rem dimension values needed here, but its DTCG 2025.10 support is incomplete. Use explicit base-plus-theme context mapping, as permitted by the architecture, rather than claiming a conformant DTCG Resolver.

Sorted primitive, semantic, component and template files form the base graph. Duplicate paths are rejected before merge. `dark.tokens.json` may override existing semantic paths with the same type. Validate the complete graph in each context, then let Style Dictionary resolve aliases and transform structured values. A small project format retains the original whole-token aliases as CSS `var()` references and emits the complete graph at each root selector.

The accepted subset is group-inherited or token-local `$type`, `$value`, optional `$description`, whole-token aliases, sRGB color objects with three numeric components in [0,1], optional numeric alpha in [0,1] and a matching six-digit hex fallback, nonnegative px/rem dimension objects, and finite numbers. Unsupported metadata, types, interpolation, JSON pointers, `$root`, `$extends`, color spaces and special color components are rejected. Nonprimitive tokens must be aliases. This is intentionally a small project validator, not a complete DTCG parser.

The compiler holds a cross-process lock through validation and atomic replacement, writes only changed content and leaves the previous file untouched on failure. Watch failures explicitly mark that file as stale; the next valid edit recovers. Tests cover transformations, alias chains, context restrictions, duplicates, collisions, layers, concurrent writers, failure preservation and watcher add/change/unlink/recovery.

References: [Style Dictionary DTCG support](https://styledictionary.com/info/dtcg/), [built-in transforms](https://styledictionary.com/reference/hooks/transforms/predefined/), [DTCG 2025.10](https://www.designtokens.org/tr/2025.10/).
