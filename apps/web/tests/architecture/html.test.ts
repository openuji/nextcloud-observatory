import { it, expect } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  auditDocument,
  auditInventory,
  auditOutput,
} from '../../scripts/audit-html.mjs';

const valid =
  '<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fixture</title><link rel="stylesheet" href="/main.css"></head><body><main><h1>Fixture</h1><!--[--><details><summary>More</summary>Content</details><!--]--></main></body></html>';

it('allows native HTML, complete SSR content and harmless Vue fragment comments', () => {
  expect(auditDocument(valid).references).toEqual(['/main.css']);
});
it.each([
  '<astro-island></astro-island>',
  '<astro-slot></astro-slot>',
  '<astro-static-slot></astro-static-slot>',
  '<script>alert(1)</script>',
  '<script type="application/json">{"state":1}</script>',
  '<script type="module" src="/unknown.js"></script>',
  '<link rel="modulepreload" href="/client.js">',
  '<link rel="preload" as="script" href="/client.js">',
  '<style>.a{color:red}</style>',
  '<p data-v-abc>Scoped</p>',
  '<div data-astro-cid-abc>Scope</div>',
  '<button onclick="run()">Action</button>',
  '<table><tr><th>Title</th></tr></table>',
  '<p id="same">First</p><p id="same">Second</p>',
  '<a href="java&#x73;cript:alert(1)">Run code</a>',
  '<a href="java&#x0a;script:alert(1)">Run code</a>',
  '<script type="importmap">{"imports":{"app":"/runtime.js"}}</script>',
  '<iframe src="https://example.test/embedded"></iframe>',
  '<svg><script href="/runtime.js"></script></svg>',
])('rejects invalid built HTML %#', (bad) => {
  expect(() =>
    auditDocument(valid.replace('</main>', `${bad}</main>`)),
  ).toThrow();
});
it('requires a module inventory and rejects framework runtimes by module ID', () => {
  expect(() =>
    auditInventory([
      { file: 'runtime.js', modules: ['node_modules/vue/dist/vue.js'] },
    ]),
  ).toThrow(/Unapproved/);
  expect(() =>
    auditDocument(
      valid.replace(
        '</main>',
        '<script type="module" src="/unknown.js"></script></main>',
      ),
      { route: '/enhanced/' },
    ),
  ).toThrow(/Unapproved|Unexpected/);
});
it('fails for missing build output', async () => {
  await expect(
    auditOutput('/missing-observatory-build', '/missing-inventory.json'),
  ).rejects.toThrow();
});

it('audits nested documents and rejects broken local assets and fragment targets', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-audit-'));
  try {
    const inventory = path.join(root, 'inventory.json');
    await writeFile(inventory, '[]');
    await mkdir(path.join(root, 'nested'));
    await writeFile(path.join(root, 'index.html'), valid);
    await writeFile(path.join(root, 'nested/index.html'), valid);
    await expect(auditOutput(root, inventory)).rejects.toThrow(
      /Missing local reference/,
    );
    await writeFile(path.join(root, 'main.css'), 'body { margin: 0 }');
    await expect(auditOutput(root, inventory)).resolves.toEqual({
      pages: 2,
      scripts: 0,
    });
    await writeFile(
      path.join(root, 'nested/index.html'),
      valid.replace('</main>', '<a href="/#missing">Broken link</a></main>'),
    );
    await expect(auditOutput(root, inventory)).rejects.toThrow(
      /Missing fragment/,
    );
    await writeFile(path.join(root, 'nested/index.html'), valid);
    await writeFile(
      path.join(root, 'unexpected.js'),
      'console.log("unexpected")',
    );
    await expect(auditOutput(root, inventory)).rejects.toThrow(
      /JS files do not match/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects malformed raw HTML rather than relying on browser repair', () => {
  expect(() =>
    auditDocument(
      valid.replace(
        '</main>',
        '<p id="a" id="b">Duplicate attribute</p></main>',
      ),
    ),
  ).toThrow(/Malformed HTML/);
});
