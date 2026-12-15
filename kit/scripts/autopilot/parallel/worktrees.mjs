// One worktree per task in the worktree folder, with the untracked files the configuration names and its dependencies fetched; a task's worktree registered elsewhere is used and removed where git has it.

import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { config } from '../config/active.mjs';
import { parsePattern } from '../config/patterns.mjs';
import { git, lastLine, run } from '../shell.mjs';
import { pathKey, worktreesDir, worktreesFolder } from './worktrees/folder.mjs';
import { clearGoneRecords } from './worktrees/gone.mjs';
import { mergedBranchRefusal } from './worktrees/merged.mjs';
import { ownershipRefusal, reopenRefusal } from './worktrees/ownership.mjs';
import { branchRecord, isRegistered, worktreeRecords } from './worktrees/records.mjs';

const SCRATCH_LINE = '.scratch/';
const NOTES_FILE = join('.scratch', 'task-notes.md');
const STEP_TIMEOUT_MS = 15 * 60 * 1000;

const folderName = (branch) => branch.replace(/\//g, '-');

export function worktreePath(root, branch) {
  return join(worktreesDir(root), folderName(branch));
}

function copyTree(from, to, suffix) {
  if (!existsSync(from)) return;
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    const target = join(to, name);
    if (statSync(source).isDirectory()) copyTree(source, target, suffix);
    else if (name.endsWith(suffix) && !existsSync(target)) {
      mkdirSync(to, { recursive: true });
      cpSync(source, target);
    }
  }
}

export function copyUntracked(root, path) {
  for (const pattern of config().worktrees.copy) {
    const { prefix, suffix, tree } = parsePattern(pattern);
    if (tree) copyTree(join(root, prefix), join(path, prefix), suffix);
    else if (existsSync(join(root, prefix)) && !existsSync(join(path, prefix))) cpSync(join(root, prefix), join(path, prefix));
  }
}

/** Runs a configured `{folder, run}` step in its folder under `path`. */
export function runStep(path, { folder, run: [command, ...args] }) {
  return run(command, args, { cwd: join(path, folder), timeoutMs: STEP_TIMEOUT_MS });
}

export function refExists(root, ref) {
  return run('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root }).ok;
}

function excludeScratch(path) {
  const found = run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: path });
  if (!found.ok) return;
  const file = resolve(path, found.stdout.trim());
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (text.split(/\r?\n/).some((line) => line.trim() === SCRATCH_LINE)) return;
  mkdirSync(dirname(file), { recursive: true });
  const gap = text === '' || text.endsWith('\n') ? '' : '\n';
  appendFileSync(file, `${gap}${SCRATCH_LINE}\n`);
}

function reopen(root, records, path, branch) {
  const refused = reopenRefusal(root, records, path, branch);
  if (refused) return { reason: refused };
  copyUntracked(root, path);
  excludeScratch(path);
  return { path, created: false };
}

function readRecords(root) {
  try {
    return { records: worktreeRecords(root) };
  } catch (error) {
    return { reason: error.message };
  }
}

/** The arguments of git worktree add after `add`: the local branch, else the branch only on origin unless it was merged there, else a new branch at origin/main. */
function startOf(root, branch, path) {
  if (refExists(root, `refs/heads/${branch}`)) return { args: [path, branch] };
  if (!refExists(root, `refs/remotes/origin/${branch}`)) return { args: ['--no-track', '-b', branch, path, 'refs/remotes/origin/main'] };
  const reason = mergedBranchRefusal(root, branch);
  return reason ? { reason } : { args: ['-b', branch, path, `refs/remotes/origin/${branch}`] };
}

/** Opens the branch's worktree: where git has it, else in the worktree folder; answers `{ reason }` and changes nothing when the folder is refused, holds a folder git does not register, or is not the branch's own worktree of this project, or the branch stands only on origin where its pull request merged it; the branch's own records whose folder is gone are removed first, and a locked one or another's record at the path is refused. */
export function openWorktree(root, branch) {
  const folder = worktreesFolder(root);
  if (folder.reason) return { reason: folder.reason };
  const { records, reason } = readRecords(root);
  if (reason) return { reason };
  const registered = branchRecord(records, root, branch);
  if (registered) return reopen(root, records, registered.path, branch);
  const path = join(folder.dir, folderName(branch));
  if (existsSync(path)) {
    if (!isRegistered(records, path)) return { reason: `${path} exists, and git of this project names no worktree there; begin left it as it is.` };
    return reopen(root, records, path, branch);
  }
  const blocked = clearGoneRecords(root, records, path, branch);
  if (blocked) return { reason: blocked };
  git(['fetch', 'origin'], root);
  const start = startOf(root, branch, path);
  if (start.reason) return { reason: start.reason };
  mkdirSync(folder.dir, { recursive: true });
  git(['worktree', 'add', ...start.args], root);
  copyUntracked(root, path);
  excludeScratch(path);
  for (const dependency of config().dependencies) {
    if (dependency.files.some((file) => existsSync(join(path, file)))) runStep(path, dependency);
  }
  return { path, created: true };
}

const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 3 };

function unlinkGitFile(path) {
  const link = join(path, '.git');
  if (existsSync(link) && statSync(link).isFile()) rmSync(link, { force: true });
}

const inFolder = (path, dir) => pathKey(dirname(path)) === pathKey(dir) && !['.', '..'].includes(basename(path));

function removeLeftovers(path, remove) {
  if (!existsSync(path)) return null;
  try {
    unlinkGitFile(path);
    remove(path, REMOVE_OPTIONS);
    return null;
  } catch (error) {
    return error.message.trim().split('\n').at(-1).slice(0, 300);
  }
}

function removeFolder(root, records, path, dir, remove) {
  if (!existsSync(path)) return null;
  const ours = inFolder(path, dir);
  if (ours) rmSync(join(path, NOTES_FILE), { force: true });
  const removed = isRegistered(records, path) ? run('git', ['worktree', 'remove', '--force', path], { cwd: root }) : null;
  const reason = (ours ? removeLeftovers(path, remove) : null) ?? (removed && !removed.ok ? lastLine(removed) : null);
  return existsSync(path) ? { path, reason: reason ?? 'the folder is still there' } : null;
}

/** Removes the task's notes, then its worktree, whatever git leaves of a folder in the worktree folder, and its branch; names the folder and the reason when it still exists; a locked worktree is left alone with the reason `locked`, a folder that holds a `.git` and is not the branch's own worktree of this project is left as it is with the reason, and a refused worktree folder removes nothing. */
export function closeWorktree(root, branch, remove = rmSync) {
  const folder = worktreesFolder(root);
  const { records, reason: unread } = readRecords(root);
  if (folder.reason) return { path: (records && branchRecord(records, root, branch)?.path) ?? null, reason: folder.reason };
  if (unread) return { path: join(folder.dir, folderName(branch)), reason: 'git worktree list failed' };
  const path = branchRecord(records, root, branch)?.path ?? join(folder.dir, folderName(branch));
  if (records.some((record) => record.key === pathKey(path) && record.locked)) return { path, reason: 'locked' };
  const refused = ownershipRefusal(root, records, path, branch);
  const stuck = refused ? { path, reason: refused } : removeFolder(root, records, path, folder.dir, remove);
  run('git', ['worktree', 'prune'], { cwd: root });
  run('git', ['branch', '-D', branch], { cwd: root });
  return stuck;
}
