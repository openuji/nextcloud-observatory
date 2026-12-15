import chokidar from 'chokidar';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTokens, projectRoot } from './build-tokens.mjs';

export function watchTokens(root = projectRoot, report = console.log) {
  let timer;
  let queue = Promise.resolve();
  const watcher = chokidar.watch(path.join(root, 'src'), {
    ignoreInitial: true,
    ignored: (filename) => filename.split(path.sep).includes('generated'),
  });
  const schedule = (event, filename) => {
    if (
      !filename.endsWith('.tokens.json') ||
      !['add', 'change', 'unlink'].includes(event)
    )
      return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue.then(async () => {
        try {
          const changed = await buildTokens(root);
          report(`Tokens valid (${changed ? 'updated' : 'unchanged'}).`);
        } catch (error) {
          report(
            `Token build FAILED; previous CSS is NOT current: ${error.message}`,
          );
        }
      });
    }, 75);
  };
  watcher.on('all', schedule);
  return {
    ready: new Promise((resolve) => watcher.on('ready', resolve)),
    async close() {
      clearTimeout(timer);
      await watcher.close();
      await queue;
    },
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await buildTokens();
  const watcher = watchTokens();
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, async () => {
      await watcher.close();
      process.exit(0);
    });
}
