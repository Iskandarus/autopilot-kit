// Where the project's worktrees go: beside the main folder by worktrees.folder, or under the machine folder AUTOPILOT_WORKTREES_ROOT names, refused when that place is unusable.

import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { config } from '../../config/active.mjs';

export const ROOT_VARIABLE = 'AUTOPILOT_WORKTREES_ROOT';

/** A comparable form of a path: the real path of its nearest existing folder with the rest added, lower case on Windows. */
export function pathKey(path) {
  const full = resolve(path);
  const rest = [];
  let base = full;
  while (!existsSync(base) && dirname(base) !== base) {
    rest.unshift(basename(base));
    base = dirname(base);
  }
  const real = join(existsSync(base) ? realpathSync.native(base) : base, ...rest);
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

export const insideKey = (key, parent) => key.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);

const absolute = (value) => (process.platform === 'win32' ? /^([A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(value) : value.startsWith('/'));

const lastSegment = (folder) => folder.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1);

function mainFolderRelation(dir, root) {
  const dirKey = pathKey(dir);
  const rootKey = pathKey(root);
  if (dirKey === rootKey) return 'is';
  if (insideKey(rootKey, dirKey)) return 'holds';
  return insideKey(dirKey, rootKey) ? 'sits inside' : null;
}

/** The worktree folder of the main folder `root` as `{ dir }`, or `{ reason }` when the machine folder makes it unusable. */
export function worktreesFolder(root) {
  const { folder } = config().worktrees;
  const value = process.env[ROOT_VARIABLE] ?? '';
  if (value === '') return { dir: resolve(root, folder) };
  if (!absolute(value)) return { reason: `${ROOT_VARIABLE} must be an absolute path: ${value}.` };
  const name = lastSegment(folder);
  if (['', '.', '..'].includes(name)) return { reason: `worktrees.folder ${folder} ends in no folder name to put under ${ROOT_VARIABLE} ${value}.` };
  const dir = join(resolve(value), name);
  const relation = mainFolderRelation(dir, root);
  return relation ? { reason: `The worktree folder ${dir} under ${ROOT_VARIABLE} ${relation} the main folder ${root}.` } : { dir };
}

/** The worktree folder; throws the reason when it is refused. */
export function worktreesDir(root) {
  const found = worktreesFolder(root);
  if (found.reason) throw new Error(found.reason);
  return found.dir;
}
