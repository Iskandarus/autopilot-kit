// The fixture of the history command: a folder with month files, and the command called on a fake clock.

import { TEMP } from '../../../support/temp.mjs';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../../../resources/resources.mjs';

export const NOW = '2026-12-14T12:00:00Z';

/** A folder whose month files hold `lines`, each in the file of its month. */
export function folderWith(lines) {
  const dir = mkdtempSync(join(TEMP, 'history-print-'));
  const folder = join(dir, 'resources-history');
  mkdirSync(folder);
  for (const [month, own] of Map.groupBy(lines, (line) => line.at.slice(0, 7))) {
    writeFileSync(join(folder, `${month}.jsonl`), own.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }
  return dir;
}

/** Calls the command on `dir` at `NOW` and answers its code, its stdout and its stderr, and the names the folder holds afterwards. */
export async function cli(dir, argv) {
  const out = [];
  const err = [];
  const code = await main(argv, { dir, now: () => Date.parse(NOW), watch: null, out: (text) => out.push(text), err: (text) => err.push(text) });
  return { code, out: out.join('\n'), err: err.join('\n'), files: readdirSync(dir).sort() };
}

export const place = (key, at, event, extra = {}) => ({ at, event, key, resource: 'cpu', holder: 'lead-test', agent: 'checks', project: 'kit', what: 'w', exclusive: true, ...extra });

export const run = (key, at, event, extra = {}) => ({ at, event, key, repo: 'd:/kit', project: 'kit', holder: 'lead-test', agent: 'checks', ...extra });
