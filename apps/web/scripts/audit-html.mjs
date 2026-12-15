import { parse } from 'parse5';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const enhancement =
  'tests/site/pages/enhanced.astro?astro&type=script&index=0&lang.ts';
const approvedModules = new Set([
  enhancement,
  'src/components/Disclosure/Disclosure.behavior.ts',
]);
const fail = (message) => {
  throw new Error(message);
};

export function auditInventory(inventory) {
  if (!Array.isArray(inventory)) fail('Invalid client inventory');
  const files = new Set();
  for (const chunk of inventory) {
    if (files.has(chunk.file)) fail('Duplicate client chunk');
    files.add(chunk.file);
    if (
      !Array.isArray(chunk.modules) ||
      chunk.modules.length === 0 ||
      chunk.modules.some((id) => !approvedModules.has(id))
    )
      fail(`Unapproved browser module in ${chunk.file}`);
    if (chunk.entry && chunk.facade !== enhancement)
      fail(`Unapproved entry ${chunk.facade}`);
    if (!/^[a-f0-9]{64}$/.test(chunk.sha256))
      fail('Missing chunk content digest');
  }
  for (const chunk of inventory)
    for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
      if (!files.has(imported))
        fail(`Uninventoried browser import ${imported}`);
    }
}

export function auditDocument(
  html,
  { route = '/', inventory = [], allowEmpty = false } = {},
) {
  auditInventory(inventory);
  const parseErrors = [];
  const document = parse(html, {
    onParseError: (error) => parseErrors.push(error.code),
  });
  if (parseErrors.length) fail(`Malformed HTML: ${parseErrors.join(', ')}`);
  const nodes = [];
  function walk(node) {
    nodes.push(node);
    for (const child of node.childNodes ?? []) walk(child);
    if (node.content) walk(node.content);
  }
  walk(document);
  const elements = nodes.filter((node) => node.tagName);
  const attrs = (node) =>
    Object.fromEntries(
      (node.attrs ?? []).map(({ name, value }) => [name, value]),
    );
  const root = elements.find((node) => node.tagName === 'html');
  if (
    !nodes.some((node) => node.nodeName === '#documentType') ||
    !attrs(root).lang
  )
    fail('Missing doctype or document language');
  if (!['light', 'dark'].includes(attrs(root)['data-theme']))
    fail('Missing explicit root theme');
  if (
    !elements.some(
      (node) =>
        node.tagName === 'title' &&
        node.childNodes.some((text) => text.value?.trim()),
    )
  )
    fail('Missing title');
  if (
    !elements.some(
      (node) => node.tagName === 'meta' && attrs(node).charset === 'utf-8',
    )
  )
    fail('Missing charset');
  if (
    !elements.some(
      (node) => node.tagName === 'meta' && attrs(node).name === 'viewport',
    )
  )
    fail('Missing viewport');
  if (elements.filter((node) => node.tagName === 'main').length !== 1)
    fail('Expected one main landmark');
  if (
    !allowEmpty &&
    elements.filter((node) => node.tagName === 'h1').length !== 1
  )
    fail('Expected one meaningful h1');
  if (
    !elements.some(
      (node) => node.tagName === 'link' && attrs(node).rel === 'stylesheet',
    )
  )
    fail('Missing external stylesheet');
  const references = [];
  const ids = new Set();
  const scripts = [];
  for (const node of elements) {
    const attributes = attrs(node);
    if (
      [
        'astro-island',
        'astro-slot',
        'astro-static-slot',
        'style',
        'base',
      ].includes(node.tagName)
    )
      fail(`Forbidden tag ${node.tagName}`);
    for (const key of Object.keys(attributes)) {
      if (
        /^(data-astro-|data-v-|data-server-rendered$|on[a-z])/.test(key) ||
        ['style', 'data-state'].includes(key)
      )
        fail(`Forbidden framework/inline attribute ${key}`);
    }
    if (attributes.id) {
      if (ids.has(attributes.id)) fail(`Duplicate id ${attributes.id}`);
      ids.add(attributes.id);
    }
    if (node.tagName === 'script') {
      if (
        route !== '/enhanced/' ||
        !attributes.src ||
        attributes.type !== 'module'
      )
        fail(`Unexpected executable/state script on ${route}`);
      const chunk = inventory.find(
        (entry) =>
          `/${entry.file}` === attributes.src &&
          entry.entry &&
          entry.facade === enhancement,
      );
      if (!chunk) fail(`Uninventoried script ${attributes.src}`);
      scripts.push(attributes.src);
    }
    if (
      node.tagName === 'link' &&
      (attributes.rel === 'modulepreload' ||
        (attributes.rel === 'preload' && attributes.as === 'script'))
    ) {
      if (
        route !== '/enhanced/' ||
        !inventory.some((entry) => `/${entry.file}` === attributes.href)
      )
        fail('Unexpected JS preload');
    }
    for (const key of ['href', 'src', 'poster', 'action']) {
      if (attributes[key]) references.push(attributes[key]);
    }
    if (attributes.srcset)
      for (const source of attributes.srcset.split(','))
        references.push(source.trim().split(/\s+/)[0]);
    if (
      node.tagName === 'table' &&
      !node.childNodes.some((child) => child.tagName === 'caption')
    )
      fail('Table without caption');
    if (node.tagName === 'th' && !['col', 'row'].includes(attributes.scope))
      fail('Table header missing scope');
  }
  if (route === '/enhanced/' && scripts.length !== 1)
    fail('Expected one enhancement script');
  return { references, ids };
}

async function allFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await allFiles(file)));
    else result.push(file);
  }
  return result;
}

export async function auditOutput(directory, inventoryFile) {
  const root = path.resolve(directory);
  const inventory = JSON.parse(await readFile(inventoryFile, 'utf8'));
  auditInventory(inventory);
  const files = await allFiles(root); // Missing output is a failure, never an empty pass.
  const htmlFiles = files.filter((file) => file.endsWith('.html'));
  if (!htmlFiles.length) fail('Missing built HTML');
  const documents = new Map();
  for (const file of htmlFiles) {
    const route = `/${path
      .relative(root, file)
      .split(path.sep)
      .join('/')
      .replace(/index\.html$/, '')}`;
    documents.set(
      file,
      auditDocument(await readFile(file, 'utf8'), {
        route,
        inventory,
        allowEmpty: path.basename(root) === 'dist' && route === '/',
      }),
    );
  }
  for (const [file, { references }] of documents) {
    const route = '/' + path.relative(root, file).split(path.sep).join('/');
    for (const ref of references) {
      const url = new URL(ref, `https://audit.invalid${route}`);
      if (url.origin !== 'https://audit.invalid') continue;
      let target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
      if (target !== root && !target.startsWith(root + path.sep))
        fail(`Asset escapes output: ${ref}`);
      const info = await stat(target).catch(() =>
        fail(`Missing local reference ${ref} in ${file}`),
      );
      if (info.isDirectory()) target = path.join(target, 'index.html');
      await stat(target).catch(() => fail(`Missing local document ${ref}`));
      if (
        url.hash &&
        documents.has(target) &&
        !documents.get(target).ids.has(decodeURIComponent(url.hash.slice(1)))
      )
        fail(`Missing fragment ${ref} in ${file}`);
    }
  }
  const jsFiles = files.filter((file) => /\.(?:m?js)$/.test(file));
  if (jsFiles.length !== inventory.length)
    fail('JS files do not match audited client inventory');
  for (const file of jsFiles) {
    const entry = inventory.find(
      (chunk) =>
        chunk.file === path.relative(root, file).split(path.sep).join('/'),
    );
    if (
      !entry ||
      createHash('sha256')
        .update(await readFile(file))
        .digest('hex') !== entry.sha256
    )
      fail(`Uninventoried or changed JavaScript ${file}`);
  }
  return { pages: htmlFiles.length, scripts: jsFiles.length };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [directory, inventory] = process.argv.slice(2);
  if (!directory || !inventory)
    fail('Usage: audit-html.mjs <built directory> <client inventory>');
  console.log(
    `${directory}: ${JSON.stringify(await auditOutput(directory, inventory))}; HTML/CSS/JS policy valid.`,
  );
}
