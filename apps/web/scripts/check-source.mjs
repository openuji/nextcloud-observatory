import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const configFile = fileURLToPath(
  new URL('../eslint.config.mjs', import.meta.url),
);
const codeFile = /\.(?:[cm]?[jt]sx?|vue|astro)$/;
const workshopFile = /\.(?:stories|fixtures|test|spec)\.[^.]+$/;
const framework = /^(?:vue(?:\/|$)|@vue\/|astro(?:[:/]|$)|@astrojs\/)/;

// Markup/CSS checks supplement parser-backed lint and the resolved import graph.
export function sourceViolations(filename, source) {
  const issues = [];
  const forbid = (pattern, message) => {
    if (pattern.test(source)) issues.push(`${filename}: ${message}`);
  };
  if (filename === 'src/layouts/StructuredData.astro') {
    // The sole raw-HTML exception: fixed script type and validated/escaped JSON.
    source = source.replace(
      /<script\s+type="application\/ld\+json"\s+id=\{id\}\s+set:html=\{serializeStructuredData\(data\)\}\s*\/>/g,
      '',
    );
  }
  forbid(
    /\b(?:client:[\w-]+|server:defer)\s*(?:=|[\s/>])/,
    'hydration/server directive',
  );
  forbid(
    /\b(?:v-html|v-model|set:html|v-on)(?:[\s=:>.]|$)|\s@[a-z]+(?:[.\w-]*)\s*=/,
    'framework-only behavior or unescaped HTML',
  );
  if (/src\/(components|templates)\//.test(filename))
    forbid(/<style\b/, 'use external CSS Modules');
  if (filename.endsWith('.module.css'))
    forbid(/var\(--primitive-/, 'UI consumes primitive tokens');
  return issues;
}

function layer(file) {
  if (file.startsWith('tests/site/')) return 5;
  if (file.startsWith('src/pages/')) return 4;
  if (file.startsWith('src/layouts/')) return 3;
  if (file.startsWith('src/templates/')) return 2;
  if (file.startsWith('src/components/')) return 1;
  if (file.startsWith('src/data/')) return 0;
  if (/^src\/(?:utils|types|styles|tokens|seo)\//.test(file)) return -1;
  return undefined;
}

/** Existing ESLint parsers handle Vue, Astro, TS and JS, including embedded scripts. */
export async function inspectSources(files, root = projectRoot) {
  /** @type {Map<string, { specifier: string, typeOnly: boolean, dynamic: boolean }[]>} */
  const references = new Map();
  const errors = [];
  const collector = {
    rules: {
      imports: {
        create(context) {
          const filename = path
            .relative(root, context.physicalFilename)
            .split(path.sep)
            .join('/');
          const record = (specifier, typeOnly = false, dynamic = false) => {
            if (typeof specifier !== 'string') {
              errors.push(`${filename}: nonliteral import cannot be reviewed`);
              return;
            }
            const list = references.get(filename) ?? [];
            list.push({ specifier, typeOnly, dynamic });
            references.set(filename, list);
          };
          return {
            ImportDeclaration: (node) =>
              record(
                node.source.value,
                node.importKind === 'type' ||
                  (node.specifiers.length > 0 &&
                    node.specifiers.every(
                      (item) => item.importKind === 'type',
                    )),
              ),
            ExportNamedDeclaration: (node) => {
              if (node.source)
                record(
                  node.source.value,
                  node.exportKind === 'type' ||
                    (node.specifiers.length > 0 &&
                      node.specifiers.every(
                        (item) => item.exportKind === 'type',
                      )),
                );
            },
            ExportAllDeclaration: (node) =>
              record(node.source.value, node.exportKind === 'type'),
            ImportExpression: (node) => record(node.source.value, false, true),
            TSImportType: (node) => record(node.source.value, true),
          };
        },
      },
    },
  };
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: configFile,
    overrideConfig: {
      plugins: { 'source-graph': collector },
      rules: { 'source-graph/imports': 'error' },
    },
  });
  const results = await eslint.lintFiles(
    [...files.keys()]
      .filter((file) => codeFile.test(file))
      .map((file) => path.join(root, file)),
  );
  for (const result of results)
    for (const message of result.messages) {
      if (message.severity === 2 || message.fatal)
        errors.push(
          `${path.relative(root, result.filePath)}:${message.line ?? 0}: ${message.message}`,
        );
    }
  return { references, errors };
}

export function auditSourceGraph(files, references) {
  const errors = [];
  const graph = new Map();
  function resolve(from, specifier) {
    const name = specifier.split('?')[0];
    let target;
    if (name.startsWith('@/')) target = 'src/' + name.slice(2);
    else if (name.startsWith('.'))
      target = path.posix.normalize(
        path.posix.join(path.posix.dirname(from), name),
      );
    else if (name.startsWith('/')) {
      errors.push(
        `${from}: absolute source imports are not supported; use @/ or relative paths`,
      );
      return;
    } else return;
    const base = target.replace(/\.(?:m?js)$/, '');
    const candidates = [
      target,
      ...[
        '.ts',
        '.mts',
        '.tsx',
        '.js',
        '.mjs',
        '.vue',
        '.astro',
        '.json',
        '.css',
      ].map((extension) => base + extension),
      ...['.ts', '.js', '.mjs'].map(
        (extension) => target + '/index' + extension,
      ),
    ];
    const result = candidates.find((candidate) => files.has(candidate));
    if (!result)
      errors.push(
        `${from}: unresolved or out-of-boundary local import ${specifier}`,
      );
    return result;
  }
  for (const [file, imports] of references) {
    const edges = [];
    for (const { specifier, typeOnly, dynamic } of imports) {
      if (
        /^(?:@storybook(?:\/|$)|storybook(?:\/|$)|vue-router(?:\/|$)|pinia(?:\/|$))/.test(
          specifier,
        ) ||
        /\.(?:stories|fixtures|test|spec)(?:[./]|$)/.test(specifier)
      )
        errors.push(
          `${file}: production workshop/router/store import ${specifier}`,
        );
      if (file.endsWith('.behavior.ts') && framework.test(specifier))
        errors.push(`${file}: framework import in behavior ${specifier}`);
      if (
        /^src\/(components|templates)\//.test(file) &&
        (/^(?:astro(?:[:/]|$)|@astrojs\/)/.test(specifier) ||
          (dynamic && framework.test(specifier)))
      )
        errors.push(`${file}: infrastructure import in portable UI`);
      const target = resolve(file, specifier);
      if (!target) continue;
      if (workshopFile.test(target))
        errors.push(`${file}: production story/fixture/test import ${target}`);
      const sourceLayer = layer(file);
      const targetLayer = layer(target);
      if (
        targetLayer === undefined ||
        sourceLayer === undefined ||
        (sourceLayer < targetLayer && !typeOnly) ||
        (/^src\/(components|templates)\//.test(file) &&
          target.startsWith('src/data/') &&
          !typeOnly)
      )
        errors.push(`${file}: reverse or forbidden dependency -> ${target}`);
      edges.push({ target, typeOnly });
    }
    graph.set(file, edges);
  }
  const done = new Set();
  const stack = [];
  function visit(file) {
    if (stack.includes(file)) {
      errors.push(
        `Circular import: ${[...stack.slice(stack.indexOf(file)), file].join(' -> ')}`,
      );
      return;
    }
    if (done.has(file)) return;
    stack.push(file);
    for (const { target } of graph.get(file) ?? []) visit(target);
    stack.pop();
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
  // Behaviors must also stay framework-free through shared helper imports.
  for (const file of graph.keys())
    if (file.endsWith('.behavior.ts')) {
      const seen = new Set();
      function behaviorVisit(current) {
        if (seen.has(current)) return;
        seen.add(current);
        if (
          (references.get(current) ?? []).some(
            (item) => !item.typeOnly && framework.test(item.specifier),
          )
        )
          errors.push(
            `${file}: transitive framework dependency through ${current}`,
          );
        for (const edge of graph.get(current) ?? [])
          if (!edge.typeOnly) {
            if (/\.(vue|astro)$/.test(edge.target))
              errors.push(
                `${file}: UI dependency in behavior -> ${edge.target}`,
              );
            behaviorVisit(edge.target);
          }
      }
      behaviorVisit(file);
    }
  return errors;
}

export function auditComponentNames(files) {
  const errors = [];
  const names = new Set();
  const owners = new Set();
  for (const file of files.keys()) {
    if (!/^src\/(components|templates)\//.test(file)) continue;
    const parts = file.split('/');
    const owner = parts[2];
    owners.add(parts.slice(0, 3).join('/'));
    if (!/^[A-Z][A-Za-z0-9]*$/.test(owner) || parts.length < 4)
      errors.push(`${file}: component directory must be PascalCase`);
    if (
      file.endsWith('.vue') &&
      (parts.length !== 4 || path.posix.basename(file) !== `${owner}.vue`)
    )
      errors.push(
        `${file}: Vue filename must match its owning component directory`,
      );
    if (
      /\.(?:module\.css|stories\.ts|tokens\.json|behavior\.ts|types\.ts|fixtures\.ts|test\.ts)$/.test(
        file,
      ) &&
      path.posix.basename(file).split('.')[0] !== owner
    )
      errors.push(`${file}: local filename must match ${owner}`);
  }
  for (const owner of owners) {
    const name = owner.split('/').at(-1);
    if (names.has(name)) errors.push(`Duplicate component name ${name}`);
    names.add(name);
    for (const suffix of ['vue', 'module.css', 'stories.ts'])
      if (!files.has(`${owner}/${name}.${suffix}`))
        errors.push(`${owner}: missing co-located ${suffix}`);
  }
  for (const file of files.keys())
    if (
      file.startsWith('src/') &&
      file.endsWith('.vue') &&
      !/^src\/(components|templates)\//.test(file)
    )
      errors.push(
        `${file}: reusable Vue UI must live in a component/template directory`,
      );
  return { errors, count: names.size };
}

export async function checkSources(root = projectRoot) {
  const files = new Map();
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!['generated', 'generated.lock'].includes(entry.name))
          await walk(file);
      } else
        files.set(
          path.relative(root, file).split(path.sep).join('/'),
          await readFile(file, 'utf8'),
        );
    }
  }
  await walk(path.join(root, 'src'));
  await walk(path.join(root, 'tests/site'));
  const names = auditComponentNames(files);
  const production = new Map(
    [...files].filter(([file]) => !workshopFile.test(file)),
  );
  const { references, errors } = await inspectSources(production, root);
  errors.push(...names.errors, ...auditSourceGraph(files, references));
  for (const [file, source] of production)
    if (codeFile.test(file) || file.endsWith('.css'))
      errors.push(...sourceViolations(file, source));
  for (const [file] of production)
    if (/^src\/(components|templates)\/[^/]+\/[^/]+\.vue$/.test(file)) {
      if (
        !(references.get(file) ?? []).some(
          ({ specifier }) =>
            specifier ===
            './' + path.posix.basename(file, '.vue') + '.module.css',
        )
      )
        errors.push(`${file}: explicitly import the component's CSS Module`);
    }
  if (errors.length) throw new Error(errors.join('\n'));
  return names.count;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log(
    `Source boundaries valid (${await checkSources()} components/templates).`,
  );
