// The waits of the relay tests: they give up after a bound with no progress, not after a wall-clock limit tuned to a free machine.
// Progress is whatever a test registers with watching(): a file written or growing, a request at the fake service.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const SECOND = 1000;
export const NO_PROGRESS_MS = 60 * SECOND;
export const CASE_TIMEOUT_MS = 4 * NO_PROGRESS_MS;
export const UNTIL_STEP_MS = 10;

const realSleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

let watched = () => '';

export const watching = (progress) => { watched = progress; };

export const currentProgress = () => watched();

export function folderProgress(...folders) {
  const walk = (folder) => {
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) return [entry.name, ...walk(path)];
      try { const { size, mtimeMs } = statSync(path); return [`${entry.name}:${size}:${mtimeMs}`]; } catch { return [entry.name]; }
    });
  };
  return folders.flatMap(walk).join('|');
}

export async function waitFor(done, failure, { bound = NO_PROGRESS_MS, now = Date.now, sleep = () => realSleep(UNTIL_STEP_MS), progress = currentProgress, tick = () => {} } = {}) {
  let seen = progress();
  let since = now();
  while (!done()) {
    const current = progress();
    if (current !== seen) {
      seen = current;
      since = now();
    } else if (now() - since > bound) {
      throw new Error(failure());
    }
    tick();
    await sleep();
  }
}

export const until = (check, what, options) => waitFor(check, () => `Timed out waiting for ${what}.`, options);
