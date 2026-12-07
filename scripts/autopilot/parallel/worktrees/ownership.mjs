// Whether the folder at a task's path is that task's own worktree in this project, for the close and for begin, read from its .git and the admin folders of this project's git, never from git run inside the folder.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { run } from '../../shell.mjs';
import { pathKey } from './folder.mjs';

const CLOSE_LEFT = 'the close left it as it is.';
export const BEGIN_LEFT = 'begin left it as it is.';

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

function otherBranch(record, path, branch, left) {
  if (record.branch === `refs/heads/${branch}`) return null;
  const whose = record.branch ? `the worktree of ${shortBranch(record.branch)}` : 'a worktree with a detached HEAD';
  return `${path} is ${whose}, not of ${branch}; ${left}`;
}

function recordRefusal(root, record, path, branch, left) {
  const other = otherBranch(record, path, branch, left);
  if (other) return other;
  const admin = adminFolder(path);
  const own = ofProject(admin, worktreesOfProject(root)) && pointsBack(admin, path) && onBranch(admin, branch);
  return own ? null : `${path} holds a .git that does not point to this project's worktree of ${branch}; ${left}`;
}

function refusal(root, record, path, branch, left) {
  if (!existsSync(join(path, '.git'))) return null;
  if (record) return recordRefusal(root, record, path, branch, left);
  const admin = adminFolder(path);
  const own = ofProject(admin, worktreesOfProject(root)) && (!existsSync(admin) || onBranch(admin, branch));
  return own ? null : `${path} holds a .git, and git of this project names no worktree there; ${left}`;
}

const recordAt = (records, path) => records.find((entry) => entry.key === pathKey(path));

const namesHead = (record) => Boolean(record?.branch || record?.detached);

/** The reason the close leaves the folder at `path` as it is, or null when it holds no .git, is the branch's own worktree, or links to an admin folder of this project that is gone or on the branch. */
export const ownershipRefusal = (root, records, path, branch) => refusal(root, recordAt(records, path), path, branch, CLOSE_LEFT);

/** The reason begin does not reopen the folder at `path`, or null when it is the branch's own worktree, or holds no .git and no record there names a branch or a detached HEAD. */
export function reopenRefusal(root, records, path, branch) {
  const record = recordAt(records, path);
  if (existsSync(join(path, '.git'))) return refusal(root, record, path, branch, BEGIN_LEFT);
  if (!namesHead(record)) return null;
  return otherBranch(record, path, branch, BEGIN_LEFT) ?? `${path} holds no .git, so it is not this project's worktree of ${branch}; ${BEGIN_LEFT}`;
}

/** The reason begin leaves the record at `path` as it is when it names another branch or a detached HEAD, else null. */
export const otherHeadRefusal = (record, path, branch) => otherBranch(record, path, branch, BEGIN_LEFT);
