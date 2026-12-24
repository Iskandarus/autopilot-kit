// Real repositories for the testers' steps: a bare origin, a main folder pushed to it, one worktree per task with one commit of its own, begun in a run journal.

import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { emptyTemplate } from '../../run/sections.mjs';
import { TEMP } from '../support/sandbox.mjs';

const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** A time of yesterday, so every event a step writes now comes after the events a test writes. */
export const at = (time) => `${YESTERDAY}T${time.length === 2 ? `${time}:00` : time}:00.000Z`;

export const SESSION_START = at('08');

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const LOCAL_CONFIG = [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']];

export function commitIn(folder, file, text, message = `Change ${file}`) {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
  gitIn(folder, 'add', file);
  gitIn(folder, 'commit', '-q', '-m', message);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

export const fileOf = (issue) => `app/lib/task_${issue}.dart`;
export const branchOf = (issue) => `flutter/task-${issue}`;

const line = (event) => `${JSON.stringify(event)}\n`;

/** Builds the repositories and the journal; each task changes only its own file, so no two conflict. */
export function testerRepos(issues) {
  const base = mkdtempSync(join(TEMP, 'testers-'));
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
  commitIn(root, 'app/lib/main.dart', 'void main() {}\n', 'Start');
  for (const issue of issues) commitIn(root, fileOf(issue), 'first line\n', `Add the file of ${issue}`);
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'fetch', '-q', 'origin');
  const folder = join(root, '.git', 'autopilot');
  mkdirSync(folder, { recursive: true });
  const journal = join(folder, 'run-2026-11-05-0800.md');
  writeFileSync(journal, emptyTemplate('2026-11-05 08:00'));
  const events = journal.replace(/\.md$/, '.events.jsonl');
  writeFileSync(events, line({ ts: SESSION_START, event: 'session_start' }));
  const worktrees = {};
  for (const issue of issues) {
    const worktree = join(base, 'example-wt', branchOf(issue).replace(/\//g, '-'));
    gitIn(root, 'worktree', 'add', '-q', '--no-track', '-b', branchOf(issue), worktree, 'origin/main');
    commitIn(worktree, fileOf(issue), 'task line\n', `Change the file of ${issue}`);
    appendFileSync(events, line({ ts: SESSION_START, event: 'begin', issue, branch: branchOf(issue), worktree }));
    worktrees[issue] = worktree;
  }
  return { base, origin, root, journal, events, worktrees };
}

export const headOf = (repos, issue) => gitIn(repos.worktrees[issue], 'rev-parse', 'HEAD');

export function writeEvents(repos, ...events) {
  for (const event of events) appendFileSync(repos.events, line(event));
}

export const eventsOf = (repos) => readFileSync(repos.events, 'utf8').trim().split('\n').map((text) => JSON.parse(text));

/** Moves main on origin by one commit, as another task's merge would. */
export function advanceMain(repos, file, text) {
  commitIn(repos.root, file, text, `Change ${file} on main`);
  gitIn(repos.root, 'push', '-q', 'origin', 'main');
}

/** The patch id of the task's own diff at `head`, as `git diff origin/main...<head> | git patch-id --verbatim` gives it. */
export function patchIdAt(repos, issue, head) {
  const diff = execFileSync('git', ['diff', `origin/main...${head}`], { cwd: repos.worktrees[issue], encoding: 'utf8' });
  return execFileSync('git', ['patch-id', '--verbatim'], { cwd: repos.worktrees[issue], input: diff, encoding: 'utf8' }).trim().split(/\s+/)[0];
}
