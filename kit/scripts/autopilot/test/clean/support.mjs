// A real temporary repository with a worktree folder beside it, for the clean step: leftovers made with mkdir and files of known sizes.

import { TEMP } from '../support/sandbox.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config, useConfig } from '../../config/active.mjs';

export const HOUR_MS = 60 * 60 * 1000;

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** A repository `<base>/<name>` with its worktree folder beside it; `base` is a fresh temp folder unless given. */
export function makeRepo({ base = mkdtempSync(join(TEMP, 'clean-')), name = 'main' } = {}) {
  const root = join(base, name);
  mkdirSync(join(root, 'app'), { recursive: true });
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) gitIn(root, 'config', key, value);
  writeFileSync(join(root, 'app', 'tracked.txt'), 'tracked\n');
  gitIn(root, 'add', '.');
  gitIn(root, 'commit', '-q', '-m', 'Start');
  const wt = join(base, 'example-wt');
  mkdirSync(wt);
  return { base, root, wt, context: { root } };
}

export const addWorktree = (repos, name, ...extra) => {
  const path = join(repos.wt, name);
  gitIn(repos.root, 'worktree', 'add', '-q', ...(extra.length > 0 ? extra : ['--detach']), path, ...(extra.length > 0 ? ['HEAD'] : []));
  return path;
};

export function put(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'x'.repeat(bytes));
}

export function touch(path, ageMs) {
  const when = new Date(Date.now() - ageMs);
  if (lstatSync(path).isDirectory()) for (const name of readdirSync(path)) touch(join(path, name), ageMs);
  utimesSync(path, when, when);
}

export function snapshot(path) {
  const lines = [];
  const walk = (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      const stat = lstatSync(full);
      if (stat.isDirectory() && name === '.git') continue;
      lines.push(`${full}|${stat.isDirectory() ? 'd' : stat.size}|${Math.round(stat.mtimeMs)}`);
      if (stat.isDirectory()) walk(full);
    }
  };
  walk(path);
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

export function withCaches(caches) {
  const previous = useConfig({ ...config(), clean: { caches } });
  return () => useConfig(previous);
}

export const rmQuiet = (path) => rmSync(path, { recursive: true, force: true });
