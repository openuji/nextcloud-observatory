import { it, expect, vi } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildTokens, projectRoot } from '../../scripts/build-tokens.mjs';
import { watchTokens } from '../../scripts/watch-tokens.mjs';

it('watches recursive add/change/unlink and recovers after invalid edits', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-watch-'));
  const messages: string[] = [];
  let watcher: ReturnType<typeof watchTokens> | undefined;
  try {
    await cp(
      path.join(projectRoot, 'src/tokens/primitive'),
      path.join(root, 'src/tokens/primitive'),
      { recursive: true },
    );
    await buildTokens(root);
    watcher = watchTokens(root, (message: string) => messages.push(message));
    await watcher.ready;
    const source = path.join(root, 'src/tokens/primitive/probe.tokens.json');
    const css = path.join(root, 'src/tokens/generated/tokens.css');
    const token = (value: number | string) =>
      JSON.stringify({ probe: { $type: 'number', $value: value } });
    await writeFile(source, token(1));
    await vi.waitFor(async () =>
      expect(await readFile(css, 'utf8')).toContain('--probe: 1;'),
    );
    await writeFile(source, token(2));
    await vi.waitFor(async () =>
      expect(await readFile(css, 'utf8')).toContain('--probe: 2;'),
    );
    const previous = await readFile(css, 'utf8');
    await writeFile(source, token('invalid'));
    await vi.waitFor(() =>
      expect(messages.some((message) => message.includes('FAILED'))).toBe(true),
    );
    expect(await readFile(css, 'utf8')).toBe(previous);
    await writeFile(source, token(3));
    await vi.waitFor(async () =>
      expect(await readFile(css, 'utf8')).toContain('--probe: 3;'),
    );
    await rm(source);
    await vi.waitFor(async () =>
      expect(await readFile(css, 'utf8')).not.toContain('--probe:'),
    );
    expect(
      messages.filter((message) => message.includes('valid')).length,
    ).toBeGreaterThanOrEqual(4);
  } finally {
    await watcher?.close();
    await rm(root, { recursive: true, force: true });
  }
});
