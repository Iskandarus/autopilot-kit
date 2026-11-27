// Finds the names listed in words.mjs in the files git tracks under kit/ of a repository.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORBIDDEN } from './words.mjs';

export const WORD_LIST = 'kit/scripts/autopilot/test/release/neutral/words.mjs';

const trackedUnderKit = (root) => execFileSync('git', ['ls-files', '-z', '--', 'kit'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

const matchesIn = (line) => FORBIDDEN.flatMap(({ pattern }) => [...line.matchAll(new RegExp(pattern, 'gi'))]).sort((a, b) => a.index - b.index);

const hitsIn = (path, text) => text.split(/\r?\n/).flatMap((line, index) => matchesIn(line).map((match) => ({ path, line: index + 1, text: match[0] })));

/** Every hit as `{ path, line, text }`, one per match, in the tracked files of `root` under kit/ except the word list. */
export function scanNeutral(root) {
  return trackedUnderKit(root)
    .filter((path) => path !== WORD_LIST)
    .flatMap((path) => hitsIn(path, readFileSync(join(root, path), 'utf8')));
}
