import { parse } from 'parse5';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  browserPolicy,
  noBrowserCode,
  validateBrowserPolicy,
  isFrameworkClientModule,
} from '../config/browser-policy.mjs';
import {
  validateStructuredData,
  serializeStructuredData,
} from '../src/seo/structured-data.mjs';

const fail = (message) => {
  throw new Error(message);
};
const uniqueStrings = (items) =>
  Array.isArray(items) &&
  items.every((item) => typeof item === 'string' && item.length > 0) &&
  new Set(items).size === items.length;
const localFile = (name) =>
  typeof name === 'string' &&
  !name.startsWith('/') &&
  !/[?#\\]/.test(name) &&
  name.split('/').every((part) => part && part !== '.' && part !== '..');

/** Validate every chunk, then each entry's transitive closure against its own policy. */
export function auditInventory(inventory, policy = noBrowserCode) {
  validateBrowserPolicy(policy);
  if (!Array.isArray(inventory)) fail('Invalid client inventory');
  const chunks = new Map();
  const entries = new Map();
  const approvedModules = new Set(
    policy.entries.flatMap((entry) => entry.modules),
  );
  for (const chunk of inventory) {
    if (!localFile(chunk.file) || chunks.has(chunk.file))
      fail('Duplicate or invalid client chunk');
    chunks.set(chunk.file, chunk);
    if (
      !uniqueStrings(chunk.modules) ||
      !chunk.modules.length ||
      chunk.modules.some(
        (id) => !approvedModules.has(id) || isFrameworkClientModule(id),
      )
    )
      fail(`Unapproved browser module in ${chunk.file}`);
    if (
      !Array.isArray(chunk.imports) ||
      !Array.isArray(chunk.dynamicImports) ||
      !uniqueStrings(chunk.imports) ||
      !uniqueStrings(chunk.dynamicImports) ||
      typeof chunk.entry !== 'boolean'
    )
      fail('Malformed client chunk metadata');
    if (chunk.facade !== null && !approvedModules.has(chunk.facade))
      fail(`Unapproved facade ${chunk.facade}`);
    if (chunk.entry) {
      const entry = policy.entries.find(
        (entry) => entry.source === chunk.facade,
      );
      if (!entry || entries.has(entry.id))
        fail(`Unapproved or duplicate entry ${chunk.facade}`);
      entries.set(entry.id, chunk);
    }
    if (!/^[a-f0-9]{64}$/.test(chunk.sha256))
      fail('Missing chunk content digest');
  }
  for (const chunk of inventory)
    for (const imported of [...chunk.imports, ...chunk.dynamicImports]) {
      if (!chunks.has(imported))
        fail(`Uninventoried browser import ${imported}`);
    }
  const closures = new Map();
  const reached = new Set();
  for (const entry of policy.entries) {
    const start = entries.get(entry.id);
    if (!start) fail(`Missing declared browser entry ${entry.id}`);
    const files = new Set();
    function walk(file) {
      if (files.has(file)) return;
      files.add(file);
      reached.add(file);
      const chunk = chunks.get(file);
      if (chunk.modules.some((id) => !entry.modules.includes(id)))
        fail(`Module outside entry policy ${entry.id}: ${file}`);
      for (const imported of [...chunk.imports, ...chunk.dynamicImports])
        walk(imported);
    }
    walk(start.file);
    closures.set(entry.id, files);
  }
  if (reached.size !== chunks.size)
    fail('Unreachable/unapproved browser chunk');
  return { chunks, entries, closures };
}

const attributes = (node) =>
  Object.fromEntries(
    (node?.attrs ?? []).map(({ name, value }) => [name, value]),
  );
function text(node) {
  if (['script', 'style', 'template'].includes(node.tagName)) return '';
  return node.nodeName === '#text'
    ? node.value
    : (node.childNodes ?? []).map(text).join('');
}

/**
 * @typedef {{ file: string, entry: boolean, facade: string | null, modules: string[], imports: string[], dynamicImports: string[], sha256: string }} ClientChunk
 * @param {string} html
 * @param {{ route?: string, inventory?: ClientChunk[], policy?: import('../config/browser-policy.mjs').BrowserPolicy }} options
 */
export function auditDocument(
  html,
  { route = '/', inventory = [], policy = noBrowserCode } = {},
) {
  const graph = auditInventory(inventory, policy);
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
  const root = elements.find((node) => node.tagName === 'html');
  if (
    !nodes.some((node) => node.nodeName === '#documentType') ||
    !attributes(root).lang
  )
    fail('Missing doctype or document language');
  if (!['light', 'dark'].includes(attributes(root)['data-theme']))
    fail('Missing explicit root theme');
  if (!elements.some((node) => node.tagName === 'title' && text(node).trim()))
    fail('Missing title');
  if (
    !elements.some(
      (node) => node.tagName === 'meta' && attributes(node).charset === 'utf-8',
    )
  )
    fail('Missing charset');
  if (
    !elements.some(
      (node) => node.tagName === 'meta' && attributes(node).name === 'viewport',
    )
  )
    fail('Missing viewport');
  const mains = elements.filter((node) => node.tagName === 'main');
  if (mains.length !== 1) fail('Expected one main landmark');
  const empty = !mains[0].childNodes.some(
    (node) => node.tagName || (node.nodeName === '#text' && node.value.trim()),
  );
  const headings = elements.filter((node) => node.tagName === 'h1');
  if (
    !(
      empty &&
      policy.emptyDocuments.includes(route) &&
      !text(elements.find((node) => node.tagName === 'body')).trim()
    ) &&
    (headings.length !== 1 ||
      !text(headings[0]).trim() ||
      !text(mains[0]).trim())
  )
    fail('Expected one meaningful h1 and main content');
  if (
    !elements.some(
      (node) =>
        node.tagName === 'link' && attributes(node).rel === 'stylesheet',
    )
  )
    fail('Missing external stylesheet');
  const references = [];
  const ids = new Set();
  const expectedEntries = policy.entries.filter((entry) =>
    entry.routes.includes(route),
  );
  const expectedSeo = policy.jsonLd.filter((entry) =>
    entry.routes.includes(route),
  );
  const scripts = new Set();
  const seo = new Set();
  const allowedFiles = new Set(
    expectedEntries.flatMap((entry) => [...graph.closures.get(entry.id)]),
  );
  for (const node of elements) {
    const attrs = attributes(node);
    if (
      [
        'astro-island',
        'astro-slot',
        'astro-static-slot',
        'style',
        'base',
        'iframe',
        'object',
        'embed',
      ].includes(node.tagName)
    )
      fail(`Forbidden tag ${node.tagName}`);
    for (const key of Object.keys(attrs)) {
      if (
        /^(data-astro-|data-v-|data-server-rendered$|on[a-z])/.test(key) ||
        ['style', 'data-state'].includes(key)
      )
        fail(`Forbidden framework/inline attribute ${key}`);
    }
    if (attrs.id) {
      if (ids.has(attrs.id)) fail(`Duplicate id ${attrs.id}`);
      ids.add(attrs.id);
    }
    if (
      node.tagName === 'meta' &&
      attrs['http-equiv']?.toLowerCase() === 'refresh'
    )
      fail('Unapproved redirect');
    if (node.tagName === 'script') {
      if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml')
        fail('Unapproved foreign script');
      if (attrs.type === 'application/ld+json') {
        const declaration = expectedSeo.find((entry) => entry.id === attrs.id);
        if (
          !declaration ||
          Object.keys(attrs).some((key) => !['id', 'type'].includes(key)) ||
          node.parentNode.tagName !== 'head'
        )
          fail(`Unapproved structured SEO data on ${route}`);
        const raw = node.childNodes
          .map((child) => child.value ?? '')
          .join('')
          .trim();
        const data = JSON.parse(raw);
        validateStructuredData(data, declaration.schema);
        if (raw !== serializeStructuredData(data))
          fail('Structured SEO data must use the safe canonical serializer');
        seo.add(declaration.id);
      } else {
        if (
          attrs.type !== 'module' ||
          !attrs.src ||
          Object.keys(attrs).some((key) => !['src', 'type'].includes(key)) ||
          node.childNodes.some((child) => child.value?.trim())
        )
          fail(`Unexpected executable/state script on ${route}`);
        const entry = expectedEntries.find(
          (entry) => attrs.src === `/${graph.entries.get(entry.id).file}`,
        );
        if (!entry || scripts.has(entry.id))
          fail(`Unapproved script or route: ${attrs.src} on ${route}`);
        scripts.add(entry.id);
      }
    }
    if (node.tagName === 'link') {
      const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/);
      if (rel.includes('import')) fail('Unapproved HTML import');
      if (
        rel.includes('modulepreload') ||
        ((rel.includes('preload') || rel.includes('prefetch')) &&
          (attrs.as?.toLowerCase() === 'script' ||
            /\.(?:m?js)(?:[?#]|$)/i.test(attrs.href ?? '')))
      ) {
        if (
          !attrs.href?.startsWith('/') ||
          !allowedFiles.has(attrs.href.slice(1))
        )
          fail('Unexpected JS preload');
      }
    }
    for (const key of [
      'href',
      'src',
      'poster',
      'action',
      'formaction',
      'xlink:href',
    ]) {
      if (attrs[key]) {
        const url = new URL(attrs[key], 'https://audit.invalid');
        if (['javascript:', 'vbscript:', 'data:'].includes(url.protocol))
          fail('Unapproved executable/data URL');
        references.push(attrs[key]);
      }
    }
    if (attrs.srcset)
      for (const source of attrs.srcset.split(','))
        references.push(source.trim().split(/\s+/)[0]);
    if (
      node.tagName === 'table' &&
      !node.childNodes.some((child) => child.tagName === 'caption')
    )
      fail('Table without caption');
    if (node.tagName === 'th' && !['col', 'row'].includes(attrs.scope))
      fail('Table header missing scope');
  }
  if (scripts.size !== expectedEntries.length)
    fail(`Missing declared executable script on ${route}`);
  if (seo.size !== expectedSeo.length)
    fail(`Missing declared structured SEO data on ${route}`);
  return { references, ids };
}

async function allFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await allFiles(file)));
    else result.push(file);
  }
  return result.sort();
}
export function documentRoute(relative) {
  return (
    '/' +
    relative
      .split(path.sep)
      .join('/')
      .replace(/index\.html$/, '')
  );
}
export async function builtRoutes(directory) {
  return (await allFiles(path.resolve(directory)))
    .filter((file) => file.endsWith('.html'))
    .map((file) => documentRoute(path.relative(path.resolve(directory), file)));
}

export async function auditOutput(
  directory,
  inventoryFile,
  policy = noBrowserCode,
) {
  const root = path.resolve(directory);
  const inventory = JSON.parse(await readFile(inventoryFile, 'utf8'));
  auditInventory(inventory, policy);
  const files = await allFiles(root);
  const htmlFiles = files.filter((file) => file.endsWith('.html'));
  if (!htmlFiles.length) fail('Missing built HTML');
  const documents = new Map();
  const routes = new Set();
  for (const file of htmlFiles) {
    const route = documentRoute(path.relative(root, file));
    routes.add(route);
    documents.set(
      file,
      auditDocument(await readFile(file, 'utf8'), { route, inventory, policy }),
    );
  }
  for (const declared of [...policy.entries, ...policy.jsonLd])
    for (const route of declared.routes) {
      if (!routes.has(route)) fail(`Policy route absent from build: ${route}`);
    }
  for (const route of policy.emptyDocuments)
    if (!routes.has(route))
      fail(`Empty-document exception absent from build: ${route}`);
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
  const jsFiles = files.filter((file) => /\.(?:[mc]?js)$/i.test(file));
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
  const [directory, inventory, profile] = process.argv.slice(2);
  if (!directory || !inventory || !profile)
    fail(
      'Usage: audit-html.mjs <built directory> <client inventory> <policy name>',
    );
  console.log(
    `${directory}: ${JSON.stringify(await auditOutput(directory, inventory, browserPolicy(profile)))}; HTML/CSS/JS/SEO policy valid.`,
  );
}
