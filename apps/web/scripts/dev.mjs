import { spawn } from 'node:child_process';
import { buildTokens } from './build-tokens.mjs';
import { watchTokens } from './watch-tokens.mjs';

const mode = process.argv[2];
if (!['astro', 'storybook', 'all'].includes(mode))
  throw new Error('Expected astro, storybook or all');
await buildTokens();
const watcher = watchTokens();
await watcher.ready;
const children = [];
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  await watcher.close();
  await Promise.all(
    children.map((child) =>
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : new Promise((resolve) => child.once('exit', resolve)),
    ),
  );
  process.exitCode = code;
}
function start(args) {
  // Direct local binaries avoid a pnpm intermediary leaving grandchildren alive.
  const child = spawn(`node_modules/.bin/${args[0]}`, args.slice(1), {
    stdio: 'inherit',
  });
  children.push(child);
  child.once('error', (error) => {
    console.error(error);
    void stop(1);
  });
  child.once('exit', (code) => {
    if (!stopping) void stop(code ?? 1);
  });
}
if (mode !== 'storybook')
  start([
    'astro',
    'dev',
    '--ignore-lock',
    '--host',
    '127.0.0.1',
    '--port',
    '4321',
  ]);
if (mode !== 'astro')
  start([
    'storybook',
    'dev',
    '--host',
    '127.0.0.1',
    '--port',
    '6006',
    '--exact-port',
    '--disable-telemetry',
  ]);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void stop(0);
  });
