import { it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  browserPolicy,
  browserPolicies,
  validateBrowserPolicy,
  noBrowserCode,
} from '../../config/browser-policy.mjs';
import { auditDocument, auditInventory } from '../../scripts/audit-html.mjs';
import { serializeStructuredData } from '../../src/seo/structured-data.mjs';

const document = (body = '') =>
  '<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fixture</title><link rel="stylesheet" href="/main.css"></head><body><main><h1>Fixture</h1>' +
  body +
  '</main></body></html>';
const entry = {
  id: 'example',
  source: 'src/example.ts',
  modules: ['src/example.ts', 'src/helper.ts'],
  routes: ['/example/'],
};
const policy = { ...noBrowserCode, entries: [entry] };
const digest = createHash('sha256').update('export {};').digest('hex');
const chunk = (
  file: string,
  modules: string[],
  facade: string | null = null,
  isEntry = false,
  imports: string[] = [],
  dynamicImports: string[] = [],
) => ({
  file,
  modules,
  facade,
  entry: isEntry,
  imports,
  dynamicImports,
  sha256: digest,
});
const inventory = [
  chunk(
    '_astro/example.js',
    ['src/example.ts'],
    entry.source,
    true,
    [],
    ['_astro/helper.js'],
  ),
  chunk('_astro/helper.js', ['src/helper.ts']),
];

it('defaults to no browser code and fails closed for unknown policy profiles', () => {
  expect(auditInventory([]).chunks.size).toBe(0);
  expect(() => auditInventory(inventory)).toThrow(/Unapproved/);
  expect(() => browserPolicy('typo')).toThrow(/Unknown browser policy/);
  for (const value of Object.values(browserPolicies))
    expect(validateBrowserPolicy(value)).toBe(value);
});
it('approves exact transitive static/dynamic modules and only the declared routes', () => {
  expect(auditInventory(inventory, policy).closures.get('example')?.size).toBe(
    2,
  );
  const html = document(
    '<script type="module" src="/_astro/example.js"></script><link rel="modulepreload" href="/_astro/helper.js">',
  );
  expect(() =>
    auditDocument(html, { route: '/example/', inventory, policy }),
  ).not.toThrow();
  expect(() =>
    auditDocument(html, { route: '/elsewhere/', inventory, policy }),
  ).toThrow(/Unapproved|Unexpected/);
  expect(() =>
    auditDocument(document(), { route: '/example/', inventory, policy }),
  ).toThrow(/Missing declared executable/);
  expect(() =>
    auditDocument(
      document(
        '<script type="module" src="/_astro/example.js"></script><script type="module" src="/_astro/example.js"></script>',
      ),
      { route: '/example/', inventory, policy },
    ),
  ).toThrow(/Unapproved/);
});
it('rejects unknown modules, facades, external imports, duplicate chunks and unreferenced assets', () => {
  expect(() =>
    auditInventory(
      [...inventory, chunk('_astro/extra.js', ['src/helper.ts'])],
      policy,
    ),
  ).toThrow(/Unreachable/);
  expect(() => auditInventory([inventory[0], inventory[0]], policy)).toThrow(
    /Duplicate/,
  );
  expect(() =>
    auditInventory(
      [
        { ...inventory[0], imports: ['https://evil.test/code.js'] },
        inventory[1],
      ],
      policy,
    ),
  ).toThrow(/Uninventoried browser import/);
  expect(() =>
    auditInventory(
      [{ ...inventory[0], facade: 'src/unknown.ts' }, inventory[1]],
      policy,
    ),
  ).toThrow(/Unapproved facade/);
  expect(() =>
    auditInventory(
      [
        inventory[0],
        { ...inventory[1], modules: ['node_modules/vue/dist/vue.js'] },
      ],
      policy,
    ),
  ).toThrow(/Unapproved browser module/);
});
it('does not let one entry borrow modules approved only for another entry', () => {
  const another = {
    id: 'another',
    source: 'src/another.ts',
    modules: ['src/another.ts'],
    routes: ['/another/'],
  };
  const combined = { ...policy, entries: [entry, another] };
  const chunks = [
    chunk('_astro/example.js', ['src/example.ts'], entry.source, true, [
      '_astro/another.js',
    ]),
    chunk('_astro/another.js', ['src/another.ts'], another.source, true),
  ];
  expect(() => auditInventory(chunks, combined)).toThrow(
    /outside entry policy/,
  );
});
it('rejects policy typos, wildcard approvals and framework runtime approvals', () => {
  for (const invalid of [
    { ...policy, unexpected: true },
    { ...policy, entries: [entry, entry] },
    { ...policy, entries: [{ ...entry, routes: ['/*'] }] },
    { ...policy, entries: [{ ...entry, modules: [entry.source, 'src/*'] }] },
    {
      ...policy,
      entries: [
        {
          ...entry,
          modules: [entry.source, 'node_modules/@vue/runtime-dom/index.js'],
        },
      ],
    },
    {
      ...policy,
      jsonLd: [{ id: 'state', schema: 'ApplicationState', routes: ['/'] }],
    },
  ])
    expect(() => validateBrowserPolicy(invalid)).toThrow(
      /Invalid browser policy/,
    );
});

const seoPolicy = {
  ...noBrowserCode,
  jsonLd: [{ id: 'website', schema: 'WebSite', routes: ['/seo/'] }],
};
const data = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Example',
  url: 'https://example.test/',
};
const seoDocument = (payload: string, extra = '') =>
  document().replace(
    '</head>',
    `<script type="application/ld+json" id="website"${extra}>${payload}</script></head>`,
  );
it('allows only declared inline SEO identities/schemas/routes and requires them to be present', () => {
  expect(() =>
    auditDocument(seoDocument(serializeStructuredData(data)), {
      route: '/seo/',
      policy: seoPolicy,
    }),
  ).not.toThrow();
  expect(() =>
    auditDocument(seoDocument(serializeStructuredData(data))),
  ).toThrow(/Unapproved structured/);
  expect(() =>
    auditDocument(seoDocument(serializeStructuredData(data)), {
      route: '/',
      policy: seoPolicy,
    }),
  ).toThrow(/Unapproved structured/);
  expect(() =>
    auditDocument(document(), { route: '/seo/', policy: seoPolicy }),
  ).toThrow(/Missing declared structured/);
  expect(() =>
    auditDocument(
      seoDocument(serializeStructuredData(data), ' src="/data.json"'),
      { route: '/seo/', policy: seoPolicy },
    ),
  ).toThrow(/Unapproved structured/);
  expect(() =>
    auditDocument(
      seoDocument('{"@type":"WebSite","state":{"token":"secret"}}'),
      { route: '/seo/', policy: seoPolicy },
    ),
  ).toThrow();
  expect(() =>
    auditDocument(seoDocument('{invalid}'), {
      route: '/seo/',
      policy: seoPolicy,
    }),
  ).toThrow();
  expect(() =>
    auditDocument(
      seoDocument(
        '{"@context":"https://schema.org","@type":"WebSite","name":"hidden","name":"Example","url":"https://example.test/"}',
      ),
      { route: '/seo/', policy: seoPolicy },
    ),
  ).toThrow(/canonical/);
});
it('allows future static content and nested routes while keeping the same zero-JS default', () => {
  expect(() =>
    auditDocument(document(), {
      route: '/new/content/',
      policy: browserPolicies.site,
    }),
  ).not.toThrow();
  expect(() =>
    auditDocument(document('<script type="module" src="/new.js"></script>'), {
      route: '/new/content/',
      policy: browserPolicies.site,
    }),
  ).toThrow();
  const empty = document().replace('<h1>Fixture</h1>', '');
  expect(() => auditDocument(empty)).toThrow(/meaningful h1/);
  expect(() =>
    auditDocument(empty, { policy: browserPolicies.site }),
  ).not.toThrow();
  expect(() =>
    auditDocument(empty, { route: '/new/', policy: browserPolicies.site }),
  ).toThrow(/meaningful h1/);
  expect(() =>
    auditDocument(document().replace('>Fixture</h1>', '> </h1>'), {
      policy: browserPolicies.site,
    }),
  ).toThrow(/meaningful h1/);
});

it('enforces chunk digests and rejects declarations for routes absent from the build', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const { auditOutput } = await import('../../scripts/audit-html.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-policy-'));
  try {
    await mkdir(path.join(root, '_astro'));
    await writeFile(
      path.join(root, 'index.html'),
      document('<script type="module" src="/_astro/example.js"></script>'),
    );
    await writeFile(path.join(root, 'main.css'), 'body { margin: 0 }');
    const script = path.join(root, '_astro/example.js');
    const manifest = path.join(root, 'inventory.json');
    await writeFile(script, 'export {};');
    await writeFile(
      manifest,
      JSON.stringify([
        chunk('_astro/example.js', [entry.source], entry.source, true),
      ]),
    );
    const rootPolicy = { ...policy, entries: [{ ...entry, routes: ['/'] }] };
    await expect(auditOutput(root, manifest, rootPolicy)).resolves.toEqual({
      pages: 1,
      scripts: 1,
    });
    await writeFile(script, 'console.log("tampered")');
    await expect(auditOutput(root, manifest, rootPolicy)).rejects.toThrow(
      /changed JavaScript/,
    );
    await rm(script);
    await writeFile(path.join(root, 'index.html'), document());
    await writeFile(manifest, '[]');
    await expect(
      auditOutput(root, manifest, {
        ...seoPolicy,
        jsonLd: [{ id: 'website', schema: 'WebSite', routes: ['/missing/'] }],
      }),
    ).rejects.toThrow(/Policy route absent/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
