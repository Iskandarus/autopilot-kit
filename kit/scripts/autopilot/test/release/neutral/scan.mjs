// Finds the names listed in words.mjs in the files under kit/ of a repository: the ones git tracks, or every file when the tree holds no .git.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hasGit } from '../source/kit-repository.mjs';
import { FORBIDDEN } from './words.mjs';

export const WORD_LIST = 'kit/scripts/autopilot/test/release/neutral/words.mjs';

const listedByGit = (root) => execFileSync('git', ['ls-files', '-z', '--', 'kit'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);

const filesOfKit = (root) => readdirSync(join(root, 'kit'), { recursive: true }).map((path) => path.replaceAll('\\', '/')).filter((path) => statSync(join(root, 'kit', path)).isFile()).map((path) => `kit/${path}`);

const underKit = (root) => (hasGit(root) ? listedByGit(root) : filesOfKit(root));

const matchesIn = (line) => FORBIDDEN.flatMap(({ pattern }) => [...line.matchAll(new RegExp(pattern, 'gi'))]).sort((a, b) => a.index - b.index);

const hitsIn = (path, text) => text.split(/\r?\n/).flatMap((line, index) => matchesIn(line).map((match) => ({ path, line: index + 1, text: match[0] })));

/** Every hit as `{ path, line, text }`, one per match, in the tracked files of `root` under kit/ except the word list. */
export function scanNeutral(root) {
  return underKit(root)
    .filter((path) => path !== WORD_LIST)
    .flatMap((path) => hitsIn(path, readFileSync(join(root, path), 'utf8')));
}
