// The worktrees git of a project registers, read from git worktree list: each folder with its comparable key, its branch, whether its HEAD is detached and whether it is locked.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { run } from '../../shell.mjs';
import { pathKey } from './folder.mjs';

/** The records of `git worktree list --porcelain` in `root`; throws when git cannot list them. */
export function worktreeRecords(root) {
  const listed = run('git', ['worktree', 'list', '--porcelain'], { cwd: root });
  if (!listed.ok) throw new Error(`git worktree list failed: ${(listed.stderr || listed.stdout).trim().split('\n').at(-1)}`);
  const records = [];
  for (const line of listed.stdout.split(/\r?\n/).map((entry) => entry.trim())) {
    if (line.startsWith('worktree ')) records.push({ path: resolve(line.slice('worktree '.length)), branch: null, detached: false, locked: false });
    else if (records.length > 0 && line.startsWith('branch ')) records.at(-1).branch = line.slice('branch '.length);
    else if (records.length > 0 && line === 'detached') records.at(-1).detached = true;
    else if (records.length > 0 && (line === 'locked' || line.startsWith('locked '))) records.at(-1).locked = true;
  }
  return records.map((record) => ({ ...record, key: pathKey(record.path) }));
}

/** The registered worktree of `branch` whose folder exists, the main folder left out. */
export const branchRecord = (records, root, branch) => records.find((record) => record.branch === `refs/heads/${branch}` && record.key !== pathKey(root) && existsSync(record.path));

export const isRegistered = (records, path) => records.some((record) => record.key === pathKey(path));
