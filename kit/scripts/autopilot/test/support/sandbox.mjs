// Sends the home and the temp folder to temporary ones before the autopilot's modules load, so the plan limits, thresholds and session folders of a test never touch the owner's,
// and makes the main folder a test works in. Import it before anything else in a test file; both folders go when the process exits.

import { TEMP } from './temp.mjs';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export { TEMP };

export const HOME = mkdtempSync(join(TEMP, 'autopilot-home-'));
mkdirSync(join(HOME, '.claude'), { recursive: true });
process.env.TZ = 'UTC';
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
delete process.env.AUTOPILOT_HANDOFF_TOKENS;

export function mainFolder() {
  const root = join(mkdtempSync(join(tmpdir(), 'autopilot-repo-')), 'main');
  mkdirSync(root, { recursive: true });
  return { root, stateDir: join(root, '.autopilot') };
}

export function worktreeFolder(root, branch) {
  const path = join(root, '..', 'example-wt', branch.replace(/\//g, '-'));
  mkdirSync(path, { recursive: true });
  return path;
}
