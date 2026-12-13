// Reads the history of the machine's resources as it stands on the disk of a test: the month files and a single file a test or a foreign writer wrote.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const linesOf = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

/** The month files of the history, oldest first. */
export function monthFiles(dir) {
  const folder = join(dir, 'resources-history');
  return existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith('.jsonl')).sort().map((name) => join(folder, name)) : [];
}

/** The lines of every month, and after them those of the single file. */
export function historyLines(dir) {
  const single = join(dir, 'resources-history.jsonl');
  return [...monthFiles(dir), ...(existsSync(single) ? [single] : [])].flatMap(linesOf);
}
