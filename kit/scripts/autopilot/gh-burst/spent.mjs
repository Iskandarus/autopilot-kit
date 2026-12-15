// The record of a spent GraphQL limit, one file in the folder of the logs, read by the step that shows the limit; no failure of it changes an answer.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'graphql-spent.json';

/** The folder of the record: `<git common dir>/autopilot`, or null when git does not name it. */
export function recordFolder(runner, cwd) {
  try {
    const found = runner('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
    const dir = found.ok ? found.stdout.trim() : '';
    return dir ? join(dir, 'autopilot') : null;
  } catch {
    return null;
  }
}

export function writeSpent(folder, { limit, used, reset }) {
  if (!folder) return;
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, FILE), JSON.stringify({ limit, used, reset }));
  } catch {
    return;
  }
}

/** `{limit, used, reset}` of the record, or null when there is none or it cannot be read. */
export function readSpent(folder) {
  if (!folder) return null;
  try {
    const record = JSON.parse(readFileSync(join(folder, FILE), 'utf8'));
    return Number.isFinite(record?.reset) ? record : null;
  } catch {
    return null;
  }
}

export function removeSpent(folder) {
  if (!folder) return;
  try {
    rmSync(join(folder, FILE), { force: true });
  } catch {
    return;
  }
}
