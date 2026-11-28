// Gives the test process a temp folder of its own and removes it when the process exits, whether its tests passed, failed or threw,
// and drops the machine's AUTOPILOT_WORKTREES_ROOT, so no test or child step puts a worktree under the real one.
// Import it, or the sandbox that builds on it, before anything else in a test file that makes folders in the temp folder.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const testFile = basename(process.argv[1] ?? 'node').replace(/\.test\.mjs$|\.m?js$/, '').replace(/[^\w.-]/g, '-').slice(0, 24);

export const TEMP = mkdtempSync(join(tmpdir(), `kit-test-${testFile}-`));
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = TEMP;
delete process.env.AUTOPILOT_WORKTREES_ROOT;

process.on('exit', () => {
  try {
    rmSync(TEMP, { recursive: true, force: true, maxRetries: 3 });
  } catch {}
});
