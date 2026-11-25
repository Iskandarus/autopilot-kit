// Where the project's worktrees are: the main folder, the worktree folder, the records git keeps, the QA folders and the cache folders the configuration names.

import { existsSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { config } from '../../config/active.mjs';
import { run } from '../../shell.mjs';
import { qaFolderPath, qaGroups } from '../qa/folder.mjs';
import { worktreesDir } from '../worktrees.mjs';

export function pathKey(path) {
  const full = resolve(path);
  const real = existsSync(full) ? realpathSync.native(full) : full;
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

export const insideKey = (key, parent) => key.startsWith(`${parent}${sep}`);

function registeredWorktrees(root) {
  const listed = run('git', ['worktree', 'list', '--porcelain'], { cwd: root });
  if (!listed.ok) throw new Error(`git worktree list failed: ${(listed.stderr || listed.stdout).trim().split('\n').at(-1)}`);
  const records = [];
  for (const line of listed.stdout.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) records.push({ path: resolve(line.slice('worktree '.length)), locked: false });
    else if (line.startsWith('locked')) records.at(-1).locked = true;
  }
  return records.map((record) => ({ ...record, key: pathKey(record.path) }));
}

export function cleanLayout(root) {
  const registered = registeredWorktrees(root);
  const qaKeys = new Map(qaGroups().map((group) => [pathKey(qaFolderPath(root, group)), qaFolderPath(root, group)]));
  return {
    root,
    rootKey: pathKey(root),
    dir: worktreesDir(root),
    dirKey: pathKey(worktreesDir(root)),
    registered,
    isRegistered: (path) => registered.some((record) => record.key === pathKey(path)),
    qaFolders: registered.filter((record) => qaKeys.has(record.key) && existsSync(record.path)).map((record) => record.path),
    caches: config().clean.caches,
    roles: Object.keys(config().roles),
    cachePath: (qa, cache) => join(qa, ...cache.split('/')),
  };
}
