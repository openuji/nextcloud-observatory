import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { compileContexts, loadTokens } from './token-compiler.mjs';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export async function buildTokens(root = projectRoot) {
  const directory = path.join(root, 'src/tokens/generated');
  await mkdir(directory, { recursive: true });
  const release = await lockfile.lock(directory, {
    retries: { retries: 50, minTimeout: 100, maxTimeout: 200 },
    stale: 10000,
  });
  let temporary;
  try {
    const { base, dark } = await loadTokens(root);
    const css = await compileContexts(base, dark);
    const destination = path.join(directory, 'tokens.css');
    const previous = await readFile(destination, 'utf8').catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (previous === css) return false;
    temporary = path.join(directory, `.tokens.${process.pid}.tmp`);
    await writeFile(temporary, css);
    await rename(temporary, destination);
    return true;
  } finally {
    if (temporary) await rm(temporary, { force: true });
    await release();
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const changed = await buildTokens();
    console.log(`Tokens valid (${changed ? 'generated' : 'unchanged'}).`);
  } catch (error) {
    console.error(
      `Token build failed; previous CSS is NOT current: ${error.message}`,
    );
    process.exitCode = 1;
  }
}
