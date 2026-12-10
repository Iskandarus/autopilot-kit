// Gives the test process a temp folder of its own and removes it when the process exits, whether its tests passed, failed or threw,
// drops the machine's AUTOPILOT_WORKTREES_ROOT and points AUTOPILOT_RESOURCES_DIR and AUTOPILOT_HEAVY_DIR into the temp folder, so no test or child step touches the real ones.
// Import it, or the sandbox that builds on it, before anything else in a test file that makes folders in the temp folder.

import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const testFile = basename(process.argv[1] ?? 'node').replace(/\.test\.mjs$|\.m?js$/, '').replace(/[^\w.-]/g, '-').slice(0, 24);

const RETRIED = ['EPERM', 'EBUSY'];
const ATTEMPTS = 5;
const PAUSE_MS = 100;

function retried(action) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return action();
    } catch (error) {
      if (attempt === ATTEMPTS || !RETRIED.includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
    }
  }
}

export const TEMP = retried(() => mkdtempSync(join(realpathSync.native(tmpdir()), `kit-test-${testFile}-`)));
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = TEMP;
delete process.env.AUTOPILOT_WORKTREES_ROOT;
process.env.AUTOPILOT_RESOURCES_DIR = join(TEMP, 'machine-default');
process.env.AUTOPILOT_HEAVY_DIR = join(TEMP, 'heavy-default');

process.on('exit', () => {
  try {
    retried(() => rmSync(TEMP, { recursive: true, force: true, maxRetries: 3 }));
  } catch {}
});
