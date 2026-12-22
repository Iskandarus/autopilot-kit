// The kit files a tag renames only by the case of their letters, on a disk where the old and the new name are one file.

import { join } from 'node:path';
import { git, lines } from '../git.mjs';

export const folded = (path) => path.normalize('NFD').toUpperCase().toLowerCase();

/** Whether two paths that differ only by letter case are one file: both are found, and no folder lists both spellings of a part. */
function isOneFile(fs, root, a, b) {
  if (!fs.existsSync(join(root, a)) || !fs.existsSync(join(root, b))) return false;
  const [first, second] = [a.split('/'), b.split('/')];
  return first.every((part, index) => {
    if (part === second[index]) return true;
    const listed = fs.readdirSync(join(root, ...first.slice(0, index)));
    return !(listed.includes(part) && listed.includes(second[index]));
  });
}

/** Each file of `dropped` that comes back in `added` under another case of its letters and is the same file on this disk, as `{from, to}`. */
export function caseRenames(root, { dropped, added, fs }) {
  const oldNames = new Map(dropped.map((path) => [folded(path), path]));
  const pairs = added.map((to) => ({ from: oldNames.get(folded(to)), to }));
  return pairs.filter(({ from, to }) => from && isOneFile(fs, root, from, to));
}

/** The renames of `renamed` whose old name git holds in its index. */
export function heldInIndex(root, renamed) {
  if (renamed.length === 0) return [];
  const tracked = new Set(lines(git(['ls-files', '-z'], { cwd: root }).stdout, '\0'));
  return renamed.filter(({ from }) => tracked.has(from));
}
