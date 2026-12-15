import { defineConfig } from 'astro/config';
import { staticVue } from './config/static-vue.mjs';
import { sharedVite } from './config/vite.shared.ts';
import { clientInventory } from './config/client-inventory.mjs';

export default defineConfig({
  srcDir: './tests/site',
  outDir: './.test-site',
  cacheDir: './.astro/fixtures',
  output: 'static',
  integrations: [staticVue(), clientInventory('fixtures')],
  compressHTML: false,
  build: { inlineStylesheets: 'never' },
  devToolbar: { enabled: false },
  vite: { ...sharedVite, build: { assetsInlineLimit: 0 } },
});
