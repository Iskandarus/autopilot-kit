// The synthetic loader of the relay-under-load check: one busy process per core, started before the tests and stopped after them, also after a failure.

import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const AUTOPILOT = join(HERE, '..', '..');

export const WORKER = join(HERE, 'busy-worker.mjs');
export const RELAY_TEST_FILES = [
  'test/journal/history.test.mjs',
  'test/relay/idle-cut/last-result.test.mjs',
  'test/relay/limits/question.test.mjs',
  'test/run/in-flight/recover.test.mjs',
  'test/relay/interactive/prompt.test.mjs',
  'test/relay/stuck/drive.test.mjs',
  'test/relay/wait/bound.test.mjs',
].map((file) => join(AUTOPILOT, file));

export const coreCount = () => availableParallelism();

export const testArguments = (files = RELAY_TEST_FILES) => ['--test', ...files];

export const failedTests = (output) => Number(/^\S+ fail (\d+)$/m.exec(output)?.[1] ?? NaN);

const spawnWorker = () => spawn(process.execPath, [WORKER], { stdio: 'ignore', windowsHide: true });

export function startLoad(count = coreCount(), spawnOne = spawnWorker) {
  const workers = Array.from({ length: count }, () => spawnOne());
  const exited = workers.map((worker) => new Promise((resolve) => { worker.once('exit', resolve); }));
  return {
    workers,
    async stop() {
      workers.forEach((worker) => worker.kill());
      await Promise.all(exited);
    },
  };
}

export async function withLoad(work, { count = coreCount(), spawnOne = spawnWorker } = {}) {
  const load = startLoad(count, spawnOne);
  try {
    return await work(load);
  } finally {
    await load.stop();
  }
}
