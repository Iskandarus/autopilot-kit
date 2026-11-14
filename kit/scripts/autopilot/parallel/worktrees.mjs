// One worktree per task in the configured folder, with the untracked files the configuration names and its dependencies fetched.

import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config } from '../config/active.mjs';
import { parsePattern } from '../config/patterns.mjs';
import { git, run } from '../shell.mjs';

const SCRATCH_LINE = '.scratch/';
const NOTES_FILE = join('.scratch', 'task-notes.md');
const STEP_TIMEOUT_MS = 15 * 60 * 1000;

export function worktreesDir(root) {
  return resolve(root, config().worktrees.folder);
}

export function worktreePath(root, branch) {
  return join(worktreesDir(root), branch.replace(/\//g, '-'));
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

export function openWorktree(root, branch) {
  const path = worktreePath(root, branch);
  if (existsSync(path)) {
    copyUntracked(root, path);
    excludeScratch(path);
    return { path, created: false };
  }
  mkdirSync(worktreesDir(root), { recursive: true });
  git(['fetch', 'origin'], root);
  if (refExists(root, `refs/heads/${branch}`)) git(['worktree', 'add', path, branch], root);
  else if (refExists(root, `refs/remotes/origin/${branch}`)) git(['worktree', 'add', '-b', branch, path, `origin/${branch}`], root);
  else git(['worktree', 'add', '--no-track', '-b', branch, path, 'origin/main'], root);
  copyUntracked(root, path);
  excludeScratch(path);
  for (const dependency of config().dependencies) {
    if (dependency.files.some((file) => existsSync(join(path, file)))) runStep(path, dependency);
  }
  return { path, created: true };
}

/** Removes the task's notes, then its worktree and branch; names the worktree and the reason when git cannot remove it. */
export function closeWorktree(root, branch) {
  const path = worktreePath(root, branch);
  rmSync(join(path, NOTES_FILE), { force: true });
  let stuck = null;
  if (existsSync(path)) {
    const removed = run('git', ['worktree', 'remove', '--force', path], { cwd: root });
    if (!removed.ok) stuck = { path, reason: (removed.stderr || removed.stdout).trim().split('\n').at(-1).slice(0, 300) };
  }
  run('git', ['worktree', 'prune'], { cwd: root });
  run('git', ['branch', '-D', branch], { cwd: root });
  return stuck;
}
