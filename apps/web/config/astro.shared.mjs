import { defineConfig } from 'astro/config';
import { staticVue } from './static-vue.mjs';
import { sharedVite } from './vite.shared.ts';
import { clientInventory } from './client-inventory.mjs';

/** Only build locations and the inventory profile vary between site and fixtures. */
export function createAstroConfig({
  name,
  srcDir = './src',
  outDir = './dist',
  cacheDir = './.astro',
}) {
  return defineConfig({
    srcDir,
    outDir,
    cacheDir,
    output: 'static',
    integrations: [staticVue(), clientInventory(name)],
    compressHTML: false,
    build: { inlineStylesheets: 'never' },
    devToolbar: { enabled: false },
    vite: { ...sharedVite, build: { assetsInlineLimit: 0 } },
  });
}
