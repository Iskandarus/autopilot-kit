// Real repositories for the push step: a bare origin in the test's temp folder, a main folder pushed to it, and the task's worktree beside the main folder, begun in a run journal.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TEMP } from '../support/sandbox.mjs';

export const ISSUE = 7455;
export const BRANCH = 'ops/demo';
export const FILE = 'notes.txt';

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const LOCAL_CONFIG = [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']];

export function commitIn(folder, file, text, message) {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
  gitIn(folder, 'add', file);
  gitIn(folder, 'commit', '-q', '-m', message);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

export function writeBegin(root, event) {
  const folder = join(root, '.git', 'autopilot');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'run-2026-10-31-1200.events.jsonl'), `${JSON.stringify({ ts: '2026-10-31T12:00:00.000Z', event: 'begin', ...event })}\n`);
}

/** Builds the repositories with one commit of the task over main, in `file` on `branch` of `issue`; `begun: false` leaves out the begin event. */
export function taskRepos({ begun = true, issue = ISSUE, branch = BRANCH, file = FILE } = {}) {
  const base = mkdtempSync(join(TEMP, 'push-'));
  const origin = join(base, 'origin.git');
  const root = join(base, 'main');
  const hooks = join(base, 'no-hooks');
  mkdirSync(root);
  mkdirSync(hooks);
  gitIn(base, 'init', '-q', '--bare', origin);
  gitIn(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [...LOCAL_CONFIG, ['core.hooksPath', hooks]]) gitIn(root, 'config', key, value);
  commitIn(root, file, 'first line\n', 'Start');
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'fetch', '-q', 'origin');
  const worktree = join(base, 'example-wt', branch.replace(/\//g, '-'));
  gitIn(root, 'worktree', 'add', '-q', '--no-track', '-b', branch, worktree, 'origin/main');
  commitIn(worktree, file, 'task line\n', 'Change the line for the task');
  if (begun) writeBegin(root, { issue, branch, worktree });
  const bodyFile = join(base, 'pr-body.md');
  writeFileSync(bodyFile, '## What changed\n\nThe demo.\n');
  return { base, origin, root, worktree, bodyFile };
}

/** Moves main on origin by one commit, as another task's merge would. */
export function advanceMain({ root }, file, text) {
  commitIn(root, file, text, `Change ${file} on main`);
  gitIn(root, 'push', '-q', 'origin', 'main');
}

export const originHead = ({ origin }, branch) => gitIn(origin, 'rev-parse', `refs/heads/${branch}`);
