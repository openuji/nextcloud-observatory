import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildTokens } from './build-tokens.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = new URL(
  '../src/tokens/primitive/color.tokens.json',
  import.meta.url,
);
const original = await readFile(source, 'utf8');
const urls = ['http://127.0.0.1:4321', 'http://127.0.0.1:6006'];
for (const url of urls) {
  const active = await fetch(url, { signal: AbortSignal.timeout(500) }).then(
    () => true,
    () => false,
  );
  if (active)
    throw new Error(
      `Stop the existing server at ${url} before this smoke test.`,
    );
}
const child = spawn(process.execPath, ['scripts/dev.mjs', 'all'], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
child.stdout.on('data', (data) => {
  logs += String(data);
});
child.stderr.on('data', (data) => {
  logs += String(data);
});
const exited = new Promise((resolve) => child.once('exit', resolve));
let browser;
async function until(check, description, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check().catch(() => false)) return;
    if (child.exitCode !== null) throw new Error(`Dev server exited: ${logs}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${description}\n${logs}`);
}

try {
  await until(
    async () =>
      (
        await Promise.all(
          urls.map((url) => fetch(url).then((response) => response.ok)),
        )
      ).every(Boolean),
    'both servers ready',
  );
  browser = await chromium.launch();
  const site = await browser.newPage();
  const story = await browser.newPage();
  await site.goto(urls[0]);
  await story.goto(
    `${urls[1]}/iframe.html?id=components-button--primary&viewMode=story`,
  );
  await story.getByRole('button', { name: 'Save changes' }).waitFor();
  let siteLoads = 0;
  let storyLoads = 0;
  site.on('load', () => {
    siteLoads++;
  });
  story.on('load', () => {
    storyLoads++;
  });
  const siteColor = () =>
    site
      .locator('html')
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--action-primary').trim(),
      );
  const storyColor = () =>
    story
      .getByRole('button')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
  const before = [await siteColor(), await storyColor()];
  const data = JSON.parse(original);
  data.primitive.color.blue.$value = {
    colorSpace: 'srgb',
    components: [0, 0.4, 0.2],
    hex: '#006633',
  };
  await writeFile(source, JSON.stringify(data, null, 2) + '\n');
  await until(
    async () =>
      (await siteColor()) === '#006633' &&
      (await storyColor()) === 'rgb(0, 102, 51)',
    'CSS HMR in both tools',
  );
  await writeFile(source, original);
  await until(
    async () =>
      (await siteColor()) === before[0] && (await storyColor()) === before[1],
    'restored CSS HMR in both tools',
  );
  if (siteLoads || storyLoads)
    throw new Error('A document reloaded during the token-only HMR check');
  console.log(
    'HMR PASS: blue → green → original in Astro and Storybook; no document reloads or server restarts. Source restored.',
  );
} finally {
  await writeFile(source, original);
  await browser?.close();
  child.kill('SIGTERM');
  await exited;
  await buildTokens();
}
