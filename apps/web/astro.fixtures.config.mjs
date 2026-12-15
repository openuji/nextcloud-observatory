import { createAstroConfig } from './config/astro.shared.mjs';

export default createAstroConfig({
  name: 'fixtures',
  srcDir: './tests/site',
  outDir: './.test-site',
  cacheDir: './.astro/fixtures',
});
