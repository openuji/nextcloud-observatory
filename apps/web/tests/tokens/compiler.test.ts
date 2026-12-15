import { describe, it, expect } from 'vitest';
import {
  flatten,
  validate,
  themeContext,
  compileContexts,
  loadTokens,
  parseTokenJSON,
} from '../../scripts/token-compiler.mjs';
import { projectRoot, buildTokens } from '../../scripts/build-tokens.mjs';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dimension = { $type: 'dimension', $value: { value: 1.5, unit: 'rem' } };
const primitive = (data: Record<string, unknown>) => flatten(data, 'primitive');

describe('restricted DTCG graph and Style Dictionary compilation', () => {
  it('rejects duplicate JSON properties before JSON merge can hide them', () => {
    expect(() =>
      parseTokenJSON('{"a":{"$type":"number","$value":1,"$value":2}}'),
    ).toThrow(/Duplicate JSON property/);
    expect(() => parseTokenJSON('{"a":{},"a":{}}')).toThrow(
      /Duplicate JSON property/,
    );
    expect(parseTokenJSON('{"a":{"value":1},"b":{"value":2}}')).toEqual({
      a: { value: 1 },
      b: { value: 2 },
    });
    expect(() => parseTokenJSON('{/* comment */}')).toThrow();
  });
  it('compiles structured colors, px/rem, numbers and exact alias chains in both complete root contexts deterministically', async () => {
    const { base, dark } = await loadTokens(projectRoot);
    const css = await compileContexts(base, dark);
    expect(await compileContexts(base, dark)).toBe(css);
    expect(css).toContain('--primitive-size-lg: 1.5rem;');
    expect(css).toContain('--primitive-size-hairline: 1px;');
    expect(css).toContain('--primitive-line-body: 1.6;');
    expect(css).toMatch(/--primitive-color-blue: (?:#174fbe|rgb|color)/);
    const contexts = css.split(':root[data-theme="dark"]');
    expect(contexts).toHaveLength(2);
    for (const context of contexts) {
      expect(context).toContain('--button-background: var(--action-primary);');
      expect(context).toContain('--button-padding: var(--space-md);');
      expect(context).toContain('--space-md: var(--primitive-size-md);');
    }
    expect(contexts[0]).toContain(
      '--action-primary: var(--primitive-color-blue);',
    );
    expect(contexts[1]).toContain(
      '--action-primary: var(--primitive-color-blue-light);',
    );
  });
  it.each([
    [{ $type: 'duration', $value: 1 }, /Unsupported type/],
    [{ $type: 'number', $value: '1' }, /Invalid number/],
    [{ $type: 'number', $value: Infinity }, /Invalid number/],
    [{ $type: 'dimension', $value: '1rem' }, /Invalid dimension/],
    [
      { $type: 'dimension', $value: { value: 1, unit: 'em' } },
      /Invalid dimension/,
    ],
    [
      { $type: 'dimension', $value: { value: -1, unit: 'px' } },
      /Invalid dimension/,
    ],
    [{ $type: 'color', $value: '#fff' }, /Invalid color/],
    [
      { $type: 'color', $value: { colorSpace: 'srgb', components: [2, 0, 0] } },
      /Invalid color/,
    ],
    [
      {
        $type: 'color',
        $value: { colorSpace: 'display-p3', components: [0, 0, 0] },
      },
      /Invalid color/,
    ],
    [
      {
        $type: 'color',
        $value: { colorSpace: 'srgb', components: [0, 0, 0], hex: '#ffffff' },
      },
      /Invalid color hex/,
    ],
    [{ ...dimension, $extensions: {} }, /Unsupported DTCG feature/],
  ])('rejects invalid/unsupported values %#', (token, error) => {
    expect(() => validate(primitive({ test: token }))).toThrow(error);
  });
  it('rejects unresolved aliases and cycles', () => {
    expect(() =>
      validate(
        flatten({ a: { $type: 'number', $value: '{missing}' } }, 'semantic'),
      ),
    ).toThrow(/Unresolved/);
    expect(() =>
      validate(
        flatten(
          {
            a: { $type: 'number', $value: '{b}' },
            b: { $type: 'number', $value: '{a}' },
          },
          'semantic',
        ),
      ),
    ).toThrow(/cycle/);
  });
  it('rejects duplicate paths before merging, flattened collisions and token/group collisions', () => {
    const tokens = primitive({ a: dimension });
    expect(() => flatten({ a: dimension }, 'primitive', '', tokens)).toThrow(
      /Duplicate/,
    );
    expect(() =>
      validate(primitive({ a: { b: dimension }, 'a-b': dimension })),
    ).toThrow(/collision/);
    tokens.set('a.b', { ...dimension, layer: 'primitive', owner: '' });
    expect(() => validate(tokens)).toThrow(/Token\/group collision/);
  });
  it('rejects incompatible types and upward or cross-component layer aliases', () => {
    const tokens = primitive({ p: dimension });
    flatten(
      { semantic: { $type: 'number', $value: '{p}' } },
      'semantic',
      '',
      tokens,
    );
    expect(() => validate(tokens)).toThrow(/Incompatible/);
    const upward = primitive({ p: { $type: 'number', $value: '{s}' } });
    flatten({ s: { $type: 'number', $value: 1 } }, 'semantic', '', upward);
    expect(() => validate(upward)).toThrow(/Forbidden/);
    const components = primitive({ p: dimension });
    flatten(
      { a: { $type: 'dimension', $value: '{p}' } },
      'component',
      'A',
      components,
    );
    expect(() => validate(components)).toThrow(/Forbidden/);
    const cross = primitive({ p: dimension });
    flatten(
      { s: { $type: 'dimension', $value: '{p}' } },
      'semantic',
      '',
      cross,
    );
    flatten(
      { a: { $type: 'dimension', $value: '{s}' } },
      'component',
      'A',
      cross,
    );
    flatten(
      { b: { $type: 'dimension', $value: '{a}' } },
      'component',
      'B',
      cross,
    );
    expect(() => validate(cross)).toThrow(/Forbidden/);
  });
  it('restricts theme overrides to known semantic paths and unchanged types', async () => {
    const { base } = await loadTokens(projectRoot);
    for (const data of [
      { missing: dimension },
      { primitive: { size: { md: dimension } } },
      { action: { primary: dimension } },
    ]) {
      expect(() => themeContext(base, flatten(data, 'semantic'))).toThrow(
        /Invalid theme override/,
      );
    }
  });
  it('preserves number and dimension aliases through Style Dictionary', async () => {
    const base = primitive({
      p: dimension,
      n: { $type: 'number', $value: 1.5 },
    });
    flatten(
      {
        s: { $type: 'dimension', $value: '{p}' },
        ratio: { $type: 'number', $value: '{n}' },
      },
      'semantic',
      '',
      base,
    );
    const css = await compileContexts(base, new Map());
    expect(css).toContain('--s: var(--p);');
    expect(css).toContain('--ratio: var(--n);');
  });
  it('serializes concurrent writers, writes only changes, and preserves the last valid file after failure', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'observatory-tokens-'));
    try {
      await cp(
        path.join(projectRoot, 'src/tokens/primitive'),
        path.join(root, 'src/tokens/primitive'),
        { recursive: true },
      );
      const results = await Promise.all([buildTokens(root), buildTokens(root)]);
      expect(results.sort()).toEqual([false, true]);
      const file = path.join(root, 'src/tokens/generated/tokens.css');
      const valid = await readFile(file, 'utf8');
      const mtime = (await stat(file)).mtimeMs;
      expect(await buildTokens(root)).toBe(false);
      expect((await stat(file)).mtimeMs).toBe(mtime);
      await writeFile(
        path.join(root, 'src/tokens/primitive/invalid.tokens.json'),
        JSON.stringify({ bad: { $type: 'number', $value: 'bad' } }),
      );
      await expect(buildTokens(root)).rejects.toThrow(/Invalid number/);
      expect(await readFile(file, 'utf8')).toBe(valid);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
