import { it, expect } from 'vitest';
import { ESLint } from 'eslint';
import {
  checkSources,
  sourceViolations,
  auditSourceGraph,
  auditComponentNames,
  inspectSources,
} from '../../scripts/check-source.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

it('enforces production and test-site source boundaries', async () => {
  await expect(checkSources()).resolves.toBeGreaterThan(0);
});
it.each([
  ['src/pages/a.astro', '<Component client:load />'],
  ['src/pages/a.astro', '<Component server:defer />'],
  ['src/components/A/A.vue', '<button @click="run">Save</button>'],
  ['src/components/A/A.vue', '<div v-html="content" />'],
  ['src/components/A/A.vue', '<style scoped>.a{color:red}</style>'],
  ['src/components/A/A.module.css', '.a {color: var(--primitive-color-blue)}'],
  ['src/layouts/Document.astro', '<div set:html={untrusted} />'],
  [
    'src/layouts/StructuredData.astro',
    '<script type="application/ld+json" id={id} set:html={data} />',
  ],
])('rejects forbidden markup/styles %#', (filename, source) => {
  expect(sourceViolations(filename, source).length).toBeGreaterThan(0);
});
it('limits raw HTML rendering to the fixed, escaped structured-data renderer', () => {
  const safe =
    '<script type="application/ld+json" id={id} set:html={serializeStructuredData(data)} />';
  expect(sourceViolations('src/layouts/StructuredData.astro', safe)).toEqual(
    [],
  );
  expect(
    sourceViolations('src/layouts/Other.astro', safe).length,
  ).toBeGreaterThan(0);
});

const eslint = new ESLint();
it.each([
  [
    'src/components/A/A.ts',
    "import { createApp as boot } from 'vue'; boot({});",
  ],
  ['src/components/A/A.ts', "import * as Vue from 'vue'; Vue.createApp({});"],
  ['src/components/A/A.ts', "export { onMounted as later } from 'vue';"],
  ['src/components/A/A.ts', "import 'astro:assets';"],
  [
    'src/components/A/A.behavior.ts',
    "import * as Vue from 'vue'; console.log(Vue);",
  ],
  ['src/pages/a.ts', "import './a.stories';"],
  ['src/pages/a.ts', "export * from './a.fixtures';"],
])(
  'uses core ESLint restrictions for aliased/namespace/side-effect/re-export imports %#',
  async (filePath, source) => {
    const [result] = await eslint.lintText(source, { filePath });
    expect(
      result!.messages.some(
        (message) => message.ruleId === 'no-restricted-imports',
      ),
    ).toBe(true);
  },
);
it.each([
  "const name = './module'; import(name);",
  "const value = require('./module'); console.log(value);",
  "import module = require('./module'); console.log(module);",
  "const modules = import.meta.glob('./**/*.ts'); console.log(modules);",
])('rejects unanalyzable import syntax %#', async (source) => {
  const [result] = await eslint.lintText(source, {
    filePath: 'src/utils/a.ts',
  });
  expect(
    result!.messages.some(
      (message) => message.ruleId === 'no-restricted-syntax',
    ),
  ).toBe(true);
});
it('rejects browser globals in SSR UI without restricting DOM behaviors', async () => {
  const [ui] = await eslint.lintText('document.querySelector("main");', {
    filePath: 'src/components/A/A.ts',
  });
  const [behavior] = await eslint.lintText('document.querySelector("main");', {
    filePath: 'src/components/A/A.behavior.ts',
  });
  expect(
    ui!.messages.some((message) => message.ruleId === 'no-restricted-globals'),
  ).toBe(true);
  expect(behavior!.errorCount).toBe(0);
});

const sourceMap = (...files: string[]) =>
  new Map(files.map((file) => [file, '']));
const imports = (from: string, ...specifiers: string[]) =>
  new Map([
    [from, specifiers.map((specifier) => ({ specifier, typeOnly: false }))],
  ]);
it.each([
  ['src/components/A/A.ts', '@/templates/Page/Page.vue'],
  ['src/components/A/A.ts', '../../layouts/Document.astro'],
  ['src/components/A/A.ts', '@/pages/index.astro'],
  ['src/components/A/A.ts', '@/data/page.ts'],
  ['src/templates/Page/Page.vue', '@/pages/index.astro'],
  ['src/utils/helper.ts', '@/components/A/A.ts'],
])(
  'rejects resolved reverse dependencies through aliases and relative imports %#',
  (from, specifier) => {
    const files = sourceMap(
      'src/components/A/A.ts',
      'src/templates/Page/Page.vue',
      'src/layouts/Document.astro',
      'src/pages/index.astro',
      'src/data/page.ts',
      'src/utils/helper.ts',
    );
    expect(
      auditSourceGraph(files, imports(from, specifier)).join('\n'),
    ).toMatch(/reverse or forbidden dependency/);
  },
);
it('allows type-only view-model imports while rejecting all circular imports', () => {
  const files = sourceMap(
    'src/data/page.ts',
    'src/templates/Page/Page.types.ts',
  );
  const references = new Map([
    [
      'src/data/page.ts',
      [{ specifier: '@/templates/Page/Page.types', typeOnly: true }],
    ],
  ]);
  expect(auditSourceGraph(files, references)).toEqual([]);
  references.set('src/templates/Page/Page.types.ts', [
    { specifier: '@/data/page', typeOnly: true },
  ]);
  expect(auditSourceGraph(files, references).join('\n')).toMatch(
    /Circular import/,
  );
});
it('finds multi-hop barrel/dynamic import cycles and supports TS imports spelled .js', () => {
  const files = sourceMap(
    'src/utils/a.ts',
    'src/utils/b.ts',
    'src/utils/index.ts',
  );
  const references = new Map([
    ['src/utils/a.ts', [{ specifier: './index', typeOnly: false }]],
    ['src/utils/index.ts', [{ specifier: './b.js', typeOnly: false }]],
    ['src/utils/b.ts', [{ specifier: '@/utils/a', typeOnly: false }]],
  ]);
  expect(auditSourceGraph(files, references).join('\n')).toMatch(
    /Circular import/,
  );
});
it('rejects unresolved imports, aliased fixtures, tooling escapes and transitive Vue behavior helpers', () => {
  const files = sourceMap(
    'src/utils/helper.ts',
    'src/components/A/A.behavior.ts',
    'src/utils/data.fixtures.ts',
  );
  const references = new Map([
    [
      'src/components/A/A.behavior.ts',
      [
        { specifier: '@/utils/helper', typeOnly: false },
        { specifier: '@/utils/data.fixtures', typeOnly: false },
        { specifier: '../../../config/x.mjs', typeOnly: false },
      ],
    ],
    ['src/utils/helper.ts', [{ specifier: 'vue', typeOnly: false }]],
  ]);
  const errors = auditSourceGraph(files, references).join('\n');
  expect(errors).toMatch(/production.*fixture/);
  expect(errors).toMatch(/unresolved or out-of-boundary/);
  expect(errors).toMatch(/transitive framework/);
});
it('checks matching PascalCase directories, required local files and globally unique component names', () => {
  const good = sourceMap(
    'src/components/Card/Card.vue',
    'src/components/Card/Card.module.css',
    'src/components/Card/Card.stories.ts',
  );
  expect(auditComponentNames(good).errors).toEqual([]);
  for (const extra of [
    'src/components/card/Card.vue',
    'src/components/Other/Card.vue',
    'src/components/Card/Other.behavior.ts',
    'src/utils/Unexpected.vue',
  ]) {
    expect(
      auditComponentNames(new Map([...good, [extra, '']])).errors.length,
    ).toBeGreaterThan(0);
  }
  expect(
    auditComponentNames(sourceMap('src/components/Card/Card.vue')).errors.join(
      '\n',
    ),
  ).toMatch(/missing co-located/);
  expect(
    auditComponentNames(
      new Map([...good, ['src/templates/Card/Card.vue', '']]),
    ).errors.join('\n'),
  ).toMatch(/Duplicate component name/);
});
it('extracts imports with the installed Vue/Astro/TS parsers rather than matching source text', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-source-'));
  const files = new Map([
    ['src/utils/a.ts', 'export * from "./b"; export type T = import("./b").T;'],
    ['src/utils/b.ts', 'export type T = string;'],
    [
      'src/components/A/A.vue',
      '<script setup lang="ts">import "@/utils/a";</script><template><p>Example</p></template>',
    ],
    [
      'src/pages/a.astro',
      '---\nimport "@/utils/a";\n---\n<script>import("@/utils/b");</script>',
    ],
  ]);
  try {
    for (const [file, source] of files) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), source);
    }
    const { references, errors } = await inspectSources(files, root);
    expect(errors).toEqual([]);
    expect(
      references
        .get('src/components/A/A.vue')
        ?.some((item) => item.specifier === '@/utils/a'),
    ).toBe(true);
    expect(
      references.get('src/pages/a.astro')?.map((item) => item.specifier),
    ).toEqual(['@/utils/a', '@/utils/b']);
    expect(
      references
        .get('src/utils/a.ts')
        ?.some((item) => item.specifier === './b' && item.typeOnly),
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
