// Whether the folder at a task's path is that task's own worktree in this project, read from its .git and the admin folders of this project's git, never from git run inside the folder.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { run } from '../../shell.mjs';
import { pathKey } from './folder.mjs';

const LEFT = 'the close left it as it is.';

function readText(file) {
  try {
    return statSync(file).isFile() ? readFileSync(file, 'utf8').trim() : null;
  } catch {
    return null;
  }
}

function adminFolder(path) {
  const found = /^gitdir:\s*(.+)$/m.exec(readText(join(path, '.git')) ?? '');
  return found ? resolve(path, found[1].trim()) : null;
}

function worktreesOfProject(root) {
  const found = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root });
  return found.ok && found.stdout.trim() !== '' ? join(resolve(root, found.stdout.trim()), 'worktrees') : null;
}

const ofProject = (admin, worktrees) => admin !== null && worktrees !== null && pathKey(dirname(admin)) === pathKey(worktrees);

const onBranch = (admin, branch) => readText(join(admin, 'HEAD')) === `ref: refs/heads/${branch}`;

function pointsBack(admin, path) {
  const linked = readText(join(admin, 'gitdir'));
  return linked !== null && linked !== '' && pathKey(resolve(admin, linked)) === pathKey(join(path, '.git'));
}

const shortBranch = (ref) => ref.replace(/^refs\/heads\//, '');

function recordRefusal(root, record, path, branch) {
  if (record.branch !== `refs/heads/${branch}`) {
    const whose = record.branch ? `the worktree of ${shortBranch(record.branch)}` : 'a worktree with a detached HEAD';
    return `${path} is ${whose}, not of ${branch}; ${LEFT}`;
  }
  const admin = adminFolder(path);
  const own = ofProject(admin, worktreesOfProject(root)) && pointsBack(admin, path) && onBranch(admin, branch);
  return own ? null : `${path} holds a .git that does not point to this project's worktree of ${branch}; ${LEFT}`;
}

/** The reason the close leaves the folder at `path` as it is, or null when it holds no .git, is the branch's own worktree, or links to an admin folder of this project that is gone or on the branch. */
export function ownershipRefusal(root, records, path, branch) {
  if (!existsSync(join(path, '.git'))) return null;
  const record = records.find((entry) => entry.key === pathKey(path));
  if (record) return recordRefusal(root, record, path, branch);
  const admin = adminFolder(path);
  const own = ofProject(admin, worktreesOfProject(root)) && (!existsSync(admin) || onBranch(admin, branch));
  return own ? null : `${path} holds a .git, and git of this project names no worktree there; ${LEFT}`;
}
