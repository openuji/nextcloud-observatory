import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { moduleName } from '../../config/vite.shared';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { browserPolicies } from '../../config/browser-policy.mjs';
import {
  auditDocument,
  auditInventory,
  builtRoutes,
} from '../../scripts/audit-html.mjs';

const site = 'http://127.0.0.1:4321';
const fixtures = 'http://127.0.0.1:4322';
const workshop = 'http://127.0.0.1:6006';
const cssClass = (name: string, local = 'root') =>
  moduleName(
    local,
    fileURLToPath(
      new URL(
        `../../src/components/${name}/${name}.module.css`,
        import.meta.url,
      ),
    ),
  );
const storyUrl = (id: string, theme = 'light') =>
  `${workshop}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme}`;

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}
async function axe(page: Page, story = false) {
  let builder = new AxeBuilder({ page }).withTags([
    'wcag2a',
    'wcag2aa',
    'wcag21a',
    'wcag21aa',
    'wcag22aa',
  ]);
  if (story) builder = builder.include('#storybook-root');
  expect((await builder.analyze()).violations).toEqual([]);
}

test('every production document obeys its browser policy and renders without hydration', async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  const inventory = JSON.parse(
    await readFile('.artifacts/site-client.json', 'utf8'),
  );
  const policy = browserPolicies.site;
  const graph = auditInventory(inventory, policy);
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  try {
    const staticPage = await noJs.newPage();
    for (const route of await builtRoutes('dist')) {
      scripts.length = 0;
      const response = await page.goto(`${site}${route}`);
      expect(response?.ok()).toBe(true);
      auditDocument(await response!.text(), { route, policy, inventory });
      await expect(page.locator('main')).toHaveCount(1);
      await expect(
        page.locator('astro-island, astro-slot, astro-static-slot'),
      ).toHaveCount(0);
      const allowed = new Set(
        policy.entries
          .filter((entry) => entry.routes.includes(route))
          .flatMap((entry) =>
            [...graph.closures.get(entry.id)!].map((file) => `${site}/${file}`),
          ),
      );
      for (const url of scripts) expect(allowed.has(url)).toBe(true);
      await staticPage.goto(`${site}${route}`);
      expect(await staticPage.locator('main').textContent()).toBe(
        await page.locator('main').textContent(),
      );
      expect(errors).toEqual([]);
      await axe(page);
    }
  } finally {
    await noJs.close();
  }
});

test('explicit empty-document exceptions remain empty for this scaffold', async ({
  page,
}) => {
  for (const route of browserPolicies.site.emptyDocuments) {
    await page.goto(`${site}${route}`);
    await expect(page.locator('main')).toBeEmpty();
    await expect(page.locator('body')).toHaveText('');
  }
});

test('all built fixtures work with JavaScript disabled', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    for (const route of ['/', '/dark/', '/seo/']) {
      await page.goto(`${fixtures}${route}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'Community workspace',
      );
      await expect(page.getByRole('table')).toHaveClass(cssClass('Table'));
      await expect(
        page.getByRole('cell', { name: 'Northern Commons' }),
      ).toBeVisible();
      await expect(page.getByRole('listitem')).toHaveCount(3);
      const details = page.locator('details');
      await details.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(details).toHaveAttribute('open', '');
      await expect(
        details.getByText('No. The document', { exact: false }),
      ).toBeVisible();
      await page.getByRole('link', { name: 'Browse resources' }).click();
      await expect(page).toHaveURL(/#resources$/);
      const checkbox = page.getByRole('checkbox');
      await checkbox.uncheck();
      await page.getByRole('button', { name: 'Reset selection' }).click();
      await expect(checkbox).toBeChecked();
    }
    await page.goto(`${fixtures}/enhanced/`);
    const first = page.locator('details').first();
    await first.locator('summary').click();
    await expect(first).not.toHaveAttribute('open', '');
    await first.locator('summary').click();
    await expect(first.getByRole('link')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('declared SEO JSON-LD is inert, safely escaped and requires no browser script', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  const response = await page.goto(`${fixtures}/seo/`);
  const html = await response!.text();
  expect(html).toContain('\\u003c/script\\u003e');
  await expect(page.locator('script')).toHaveCount(1);
  const data = JSON.parse(
    (await page
      .locator('head > script#fixture-website[type="application/ld+json"]')
      .textContent())!,
  );
  expect(data['@type']).toBe('WebSite');
  expect(data.name).toContain('</script><script>');
  expect(scripts).toEqual([]);
  expect(errors).toEqual([]);
  await axe(page);
});

test('enhancement keeps instances independent and returns keyboard focus', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(request.url());
  });
  await page.goto(`${fixtures}/enhanced/`);
  const [first, second] = [
    page.locator('details').nth(0),
    page.locator('details').nth(1),
  ];
  await first.getByRole('textbox').focus();
  await page.keyboard.press('Escape');
  await expect(first).toHaveAttribute('open', '');
  await first.getByRole('link').focus();
  await page.keyboard.press('Escape');
  await expect(first).not.toHaveAttribute('open', '');
  await expect(first.locator('summary')).toBeFocused();
  await expect(second).toHaveAttribute('open', '');
  await second.getByRole('link').focus();
  await page.keyboard.press('Escape');
  await expect(second).not.toHaveAttribute('open', '');
  await expect(second.locator('summary')).toBeFocused();
  expect(scripts).toHaveLength(1);
  expect(errors).toEqual([]);
  await axe(page);
});

test('light and dark SSR styles differ, have visible focus, and pass scoped accessibility checks', async ({
  page,
}) => {
  const backgrounds: string[] = [];
  for (const route of ['/', '/dark/']) {
    await page.goto(`${fixtures}${route}`);
    backgrounds.push(
      await page
        .locator('html')
        .evaluate((root) => getComputedStyle(root).backgroundColor),
    );
    const button = page.getByRole('button', { name: 'Reset selection' });
    await expect(button).toHaveClass(new RegExp(cssClass('Button')));
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('link', { name: 'Skip to content' }),
    ).toBeFocused();
    expect(
      await page
        .locator(':focus-visible')
        .evaluate((root) => getComputedStyle(root).outlineStyle),
    ).toBe('solid');
    await axe(page);
  }
  expect(backgrounds).toEqual(['rgb(255, 255, 255)', 'rgb(18, 26, 39)']);
});

test('built Storybook indexes every component/template and meaningful Table/List states', async ({
  request,
}) => {
  const response = await request.get(`${workshop}/index.json`);
  expect(response.ok()).toBe(true);
  const index = await response.json();
  for (const id of [
    'components-button--primary',
    'components-card--default',
    'components-accordion--closed',
    'components-disclosure--enhanced',
    'components-table--default',
    'components-table--empty',
    'components-table--custom-cells',
    'components-list--unordered',
    'components-list--ordered',
    'components-list--empty',
    'templates-landingpage--complete-page',
  ]) {
    expect(index.entries[id]).toBeDefined();
  }
});

for (const [id, role, name] of [
  ['components-button--primary', 'button', 'Button'],
  ['components-table--default', 'table', 'Table'],
  ['components-list--unordered', 'list', 'List'],
] as const) {
  test(`built Storybook ${name} uses the same CSS Module names as SSR`, async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.goto(storyUrl(id));
    await expect(page.getByRole(role)).toHaveClass(new RegExp(cssClass(name)));
    await axe(page, true);
    expect(errors).toEqual([]);
  });
}

test('built Storybook renders the composed template and enhanced disclosure', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto(storyUrl('templates-landingpage--complete-page'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Community workspace',
  );
  await expect(page.getByRole('table')).toHaveClass(cssClass('Table'));
  await axe(page, true);
  await page.goto(storyUrl('components-disclosure--enhanced'));
  const first = page.locator('details').first();
  await first.getByRole('link').focus();
  await page.keyboard.press('Escape');
  await expect(first).not.toHaveAttribute('open', '');
  await expect(first.locator('summary')).toBeFocused();
  await expect(page.locator('details').nth(1)).toHaveAttribute('open', '');
  await axe(page, true);
  expect(errors).toEqual([]);
});

test('Storybook theme globals resolve the Button component color alias with AA contrast', async ({
  page,
}) => {
  for (const [theme, expected] of [
    ['light', 'rgb(23, 79, 190)'],
    ['dark', 'rgb(156, 189, 255)'],
  ]) {
    await page.goto(storyUrl('components-button--primary', theme));
    const button = page.getByRole('button');
    await expect(button).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme!);
    expect(
      await button.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
    ).toBe(expected);
    await axe(page, true);
  }
});

test('Storybook toolbar switches the preview document theme', async ({
  page,
}) => {
  await page.goto(`${workshop}/?path=/story/components-button--primary`);
  const frame = page.frameLocator('#storybook-preview-iframe');
  await expect(
    frame.getByRole('button', { name: 'Save changes' }),
  ).toBeVisible();
  await page.getByRole('button', { name: /theme|light/i }).click();
  await page.getByText('dark', { exact: true }).click();
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(frame.getByRole('button')).toHaveCSS(
    'background-color',
    'rgb(156, 189, 255)',
  );
});
