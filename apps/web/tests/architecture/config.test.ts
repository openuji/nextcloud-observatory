import { it, expect } from 'vitest';
import site from '../../astro.config.mjs';
import fixtures from '../../astro.fixtures.config.mjs';
import { moduleName } from '../../config/vite.shared';

it('uses the same static rendering, SSR-only integration and asset settings in both builds', () => {
  for (const config of [site, fixtures]) {
    expect(config.output).toBe('static');
    expect(config.compressHTML).toBe(false);
    expect(config.build).toEqual({ inlineStylesheets: 'never' });
    expect(config.devToolbar).toEqual({ enabled: false });
    expect(config.vite?.build?.assetsInlineLimit).toBe(0);
    expect(config.vite?.css?.modules).toMatchObject({
      generateScopedName: moduleName,
    });
    expect(config.integrations).toHaveLength(2);
    expect(config.integrations?.[0]).toMatchObject({ name: '@astrojs/vue' });
    expect(config.integrations?.[1]).toMatchObject({
      name: 'client-inventory',
    });
  }
  expect(fixtures.vite).toEqual(site.vite);
  expect(site.srcDir).toBe('./src');
  expect(site.outDir).toBe('./dist');
  expect(fixtures.srcDir).toBe('./tests/site');
  expect(fixtures.outDir).toBe('./.test-site');
  expect(fixtures.cacheDir).not.toBe(site.cacheDir);
});
