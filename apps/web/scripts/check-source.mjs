import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function sourceViolations(filename, source) {
  const issues = [];
  const forbid = (pattern, message) => {
    if (pattern.test(source)) issues.push(`${filename}: ${message}`);
  };
  forbid(
    /\b(?:client:[\w-]+|server:defer)\s*(?:=|[\s/>])/,
    'hydration/server directive',
  );
  forbid(/\b(?:createApp|createSSRApp|hydrate|mount)\s*\(/, 'client mounting');
  forbid(
    /\b(?:v-html|v-model|set:html|v-on)(?:[\s=:>.]|$)|\s@[a-z]+(?:[.\w-]*)\s*=/,
    'framework-only behavior or unescaped HTML',
  );
  forbid(
    /(?:from\s*|import\s*\()\s*['"][^'"]*\.(?:stories|fixtures)(?:[.\/]|['"])/,
    'production story/fixture import',
  );
  forbid(
    /(?:from\s*|import\s*\()\s*['"](?:@storybook\/|storybook(?:\/|['"])|vue-router|pinia)/,
    'workshop/router/store import',
  );
  if (/src\/(components|templates)\//.test(filename)) {
    forbid(
      /(?:from\s*|import\s*\()\s*['"](?:astro(?:[\/:]|['"])|@astrojs\/)/,
      'Astro import in portable UI',
    );
    forbid(
      /\b(?:fetch|onMounted|onBeforeMount|watch|watchEffect)\s*\(/,
      'data fetching or Vue client behavior in UI',
    );
    forbid(/<style\b/, 'use external CSS Modules');
    if (/src\/components\//.test(filename))
      forbid(
        /(?:from\s*|import\s*\()\s*['"][^'"]*templates\//,
        'reverse component dependency',
      );
  }
  if (filename.endsWith('.behavior.ts'))
    forbid(
      /(?:from\s*|import\s*\()\s*['"](?:vue(?:\/|['"])|astro(?:[\/:]|['"])|@astrojs\/)/,
      'framework import in behavior',
    );
  if (filename.endsWith('.module.css'))
    forbid(/var\(--primitive-/, 'UI consumes primitive tokens');
  return issues;
}

export async function checkSources(
  root = fileURLToPath(new URL('../', import.meta.url)),
) {
  const errors = [];
  const names = new Set();
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'generated') await walk(file);
        continue;
      }
      if (
        !/\.(vue|astro|ts|css)$/.test(file) ||
        /\.(stories|fixtures|test)\.ts$/.test(file)
      )
        continue;
      const relative = path.relative(root, file).split(path.sep).join('/');
      errors.push(...sourceViolations(relative, await readFile(file, 'utf8')));
      if (file.endsWith('.vue') && relative.startsWith('src/')) {
        const name = path.basename(file, '.vue');
        if (names.has(name)) errors.push(`Duplicate component name ${name}`);
        names.add(name);
        for (const suffix of ['module.css', 'stories.ts']) {
          try {
            await readFile(file.replace(/\.vue$/, `.${suffix}`));
          } catch {
            errors.push(`${relative}: missing co-located ${suffix}`);
          }
        }
      }
    }
  }
  await walk(path.join(root, 'src'));
  await walk(path.join(root, 'tests/site'));
  if (errors.length) throw new Error(errors.join('\n'));
  return names.size;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  console.log(
    `Source boundaries valid (${await checkSources()} components/templates).`,
  );
}
