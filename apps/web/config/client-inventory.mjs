import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { browserPolicy, validateBrowserPolicy } from './browser-policy.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export function clientInventory(name) {
  validateBrowserPolicy(browserPolicy(name));
  const destination = path.join(root, '.artifacts', `${name}-client.json`);
  const write = async (value) => {
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, `${JSON.stringify(value, null, 2)}\n`);
  };
  return {
    name: 'client-inventory',
    hooks: {
      'astro:build:start': () => write([]),
      'astro:build:setup': ({ updateConfig }) => {
        updateConfig({
          plugins: [
            {
              applyToEnvironment: (environment) =>
                environment.name === 'client',
              name: 'record-client-inventory',
              async generateBundle(_options, bundle) {
                const normalize = (id) =>
                  id
                    ? (id.startsWith(root)
                        ? id.slice(root.length)
                        : id
                      ).replaceAll('\\', '/')
                    : null;
                await write(
                  Object.values(bundle)
                    .filter((item) => item.type === 'chunk')
                    .map((chunk) => ({
                      file: chunk.fileName,
                      entry: chunk.isEntry,
                      facade: normalize(chunk.facadeModuleId),
                      modules: Object.keys(chunk.modules).map(normalize).sort(),
                      imports: chunk.imports,
                      dynamicImports: chunk.dynamicImports,
                      sha256: createHash('sha256')
                        .update(chunk.code)
                        .digest('hex'),
                    })),
                );
              },
            },
          ],
        });
      },
    },
  };
}
