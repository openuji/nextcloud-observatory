import StyleDictionary from 'style-dictionary';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { visit } from 'jsonc-parser';

export const cssName = (key) =>
  key
    .replaceAll('.', '-')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
const reference = /^\{([a-zA-Z0-9_.-]+)\}$/;
const own = (value, key) => Object.hasOwn(value, key);
const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (message) => {
  throw new Error(message);
};
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function parseTokenJSON(source, filename = 'token source') {
  const data = JSON.parse(source); // Strict JSON, including rejection of comments.
  const objects = [];
  visit(source, {
    onObjectBegin: () => objects.push(new Set()),
    onObjectProperty: (key) => {
      const current = objects.at(-1);
      if (current.has(key))
        fail(`Duplicate JSON property ${key} in ${filename}`);
      current.add(key);
    },
    onObjectEnd: () => objects.pop(),
  });
  return data;
}

// Deliberately narrow project subset, not a complete DTCG parser or Resolver.
export function flatten(
  data,
  layer,
  owner = '',
  result = new Map(),
  prefix = [],
  inheritedType,
) {
  if (!object(data)) fail(`Expected group/token object at ${prefix.join('.')}`);
  const type = data.$type ?? inheritedType;
  const isToken = own(data, '$value');
  for (const key of Object.keys(data)) {
    if (
      key.startsWith('$') &&
      !['$type', '$description', ...(isToken ? ['$value'] : [])].includes(key)
    )
      fail(`Unsupported DTCG feature ${key}`);
  }
  if (data.$description !== undefined && typeof data.$description !== 'string')
    fail('Invalid description');
  if (isToken) {
    if (!prefix.length || Object.keys(data).some((key) => !key.startsWith('$')))
      fail('Tokens cannot contain groups');
    if (!['color', 'dimension', 'number'].includes(type))
      fail(`Unsupported type ${type}`);
    const key = prefix.join('.');
    if (result.has(key)) fail(`Duplicate token ${key}`);
    result.set(key, { $type: type, $value: data.$value, layer, owner });
    return result;
  }
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith('$')) continue;
    if (!/^[a-zA-Z0-9-]+$/.test(key)) fail(`Unsupported token path ${key}`);
    flatten(value, layer, owner, result, [...prefix, key], type);
  }
  return result;
}

export function validate(tokens) {
  const names = new Set();
  const visited = new Set();
  const visiting = new Set();
  for (const key of tokens.keys()) {
    const name = cssName(key);
    if (names.has(name)) fail(`CSS name collision ${name}`);
    names.add(name);
    const segments = key.split('.');
    while (segments.length > 1) {
      segments.pop();
      if (tokens.has(segments.join('.'))) fail(`Token/group collision ${key}`);
    }
  }
  function visit(key) {
    if (visiting.has(key)) fail(`Alias cycle ${key}`);
    if (visited.has(key)) return;
    visiting.add(key);
    const token = tokens.get(key);
    const value = token.$value;
    const ref =
      typeof value === 'string' ? reference.exec(value)?.[1] : undefined;
    if (ref) {
      const target = tokens.get(ref);
      if (!target) fail(`Unresolved reference ${ref}`);
      if (token.$type !== target.$type) fail(`Incompatible alias type ${key}`);
      if (
        token.layer === 'primitive' ||
        (token.layer === 'semantic' && target.layer === 'component') ||
        (token.layer === 'component' &&
          (target.layer === 'primitive' ||
            (target.layer === 'component' && token.owner !== target.owner)))
      )
        fail(`Forbidden layer reference ${key} -> ${ref}`);
      visit(ref);
    } else {
      if (token.layer !== 'primitive')
        fail(`Nonprimitive token must be an alias: ${key}`);
      if (
        token.$type === 'number' &&
        (typeof value !== 'number' || !Number.isFinite(value))
      )
        fail(`Invalid number ${key}`);
      if (
        token.$type === 'dimension' &&
        (!object(value) ||
          Object.keys(value).some((k) => !['value', 'unit'].includes(k)) ||
          !Number.isFinite(value.value) ||
          !['px', 'rem'].includes(value.unit) ||
          value.value < 0)
      )
        fail(`Invalid dimension ${key}`);
      if (token.$type === 'color') {
        if (
          !object(value) ||
          Object.keys(value).some(
            (k) => !['colorSpace', 'components', 'alpha', 'hex'].includes(k),
          ) ||
          value.colorSpace !== 'srgb' ||
          !Array.isArray(value.components) ||
          value.components.length !== 3 ||
          !value.components.every(
            (n) =>
              typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1,
          ) ||
          (value.alpha !== undefined &&
            (typeof value.alpha !== 'number' ||
              !Number.isFinite(value.alpha) ||
              value.alpha < 0 ||
              value.alpha > 1))
        )
          fail(`Invalid color ${key}`);
        if (value.hex !== undefined) {
          const expected =
            '#' +
            value.components
              .map((n) =>
                Math.round(n * 255)
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join('');
          if (
            typeof value.hex !== 'string' ||
            value.hex.toLowerCase() !== expected
          )
            fail(`Invalid color hex fallback ${key}`);
        }
      }
    }
    visiting.delete(key);
    visited.add(key);
  }
  for (const key of tokens.keys()) visit(key);
  return tokens;
}

export function themeContext(base, overrides) {
  const merged = new Map(base);
  for (const [key, token] of overrides) {
    const original = base.get(key);
    if (
      !original ||
      original.layer !== 'semantic' ||
      original.$type !== token.$type
    )
      fail(`Invalid theme override ${key}`);
    merged.set(key, { ...token, layer: 'semantic', owner: '' });
  }
  return validate(merged);
}

function tree(tokens) {
  const root = {};
  for (const [key, { $type, $value }] of [...tokens].sort(([a], [b]) =>
    compare(a, b),
  )) {
    const parts = key.split('.');
    let node = root;
    for (const part of parts.slice(0, -1)) node = node[part] ??= {};
    node[parts.at(-1)] = { $type, $value };
  }
  return root;
}

// Style Dictionary performs reference resolution and structured value transforms.
// This tiny format preserves each exact alias rather than inlining resolved values.
StyleDictionary.registerFormat({
  name: 'project/context',
  format: ({ dictionary, options }) =>
    `${options.selector} {\n  color-scheme: ${options.scheme};\n${dictionary.allTokens
      .sort((a, b) => compare(a.name, b.name))
      .map((token) => {
        const original = token.original.$value;
        const ref =
          typeof original === 'string'
            ? reference.exec(original)?.[1]
            : undefined;
        return `  --${cssName(token.path.join('.'))}: ${ref ? `var(--${cssName(ref)})` : token.$value};`;
      })
      .join('\n')}\n}\n`,
});

export async function compileContexts(base, dark) {
  validate(base);
  const contexts = [
    [base, ':root, :root[data-theme="light"]', 'light'],
    [themeContext(base, dark), ':root[data-theme="dark"]', 'dark'],
  ];
  const output = [];
  for (const [tokens, selector, scheme] of contexts) {
    const dictionary = new StyleDictionary({
      tokens: tree(tokens),
      usesDtcg: true,
      log: { verbosity: 'silent', errors: { brokenReferences: 'throw' } },
      platforms: {
        css: {
          transforms: ['name/kebab', 'color/css', 'size/rem'],
          files: [
            {
              destination: 'tokens.css',
              format: 'project/context',
              options: { selector, scheme },
            },
          ],
        },
      },
    });
    const [file] = await dictionary.formatPlatform('css');
    output.push(file.output);
  }
  return `/* Generated from DTCG source. Do not edit. */\n${output.join('\n')}`;
}

export async function tokenFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['generated', 'node_modules'].includes(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await tokenFiles(filename)));
    else if (entry.name.endsWith('.tokens.json')) result.push(filename);
  }
  return result.sort();
}

export async function loadTokens(root) {
  const base = new Map();
  const dark = new Map();
  for (const filename of await tokenFiles(path.join(root, 'src'))) {
    const relative = path.relative(root, filename).split(path.sep).join('/');
    const data = parseTokenJSON(await readFile(filename, 'utf8'), relative);
    if (relative.startsWith('src/tokens/themes/')) {
      if (path.basename(filename) !== 'dark.tokens.json')
        fail(`Unknown theme context ${relative}; register it explicitly`);
      flatten(data, 'semantic', '', dark);
    } else {
      const layer = relative.startsWith('src/tokens/primitive/')
        ? 'primitive'
        : relative.startsWith('src/tokens/semantic/')
          ? 'semantic'
          : /src\/(components|templates)\//.test(relative)
            ? 'component'
            : fail(`Unknown token layer ${relative}`);
      flatten(
        data,
        layer,
        layer === 'component' ? path.dirname(relative) : '',
        base,
      );
    }
  }
  return { base, dark };
}
