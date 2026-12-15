import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { UserConfig } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

export function moduleName(name: string, filename: string): string {
  const relative = path
    .relative(root, filename.split('?')[0]!)
    .split(path.sep)
    .join('/');
  const component = path.basename(relative, '.module.css');
  const hash = createHash('sha256').update(relative).digest('hex').slice(0, 5);
  return `${component}_${name}_${hash}`;
}

export const sharedVite: UserConfig = {
  resolve: {
    alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
  },
  css: { modules: { generateScopedName: moduleName } },
};
