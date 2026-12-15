// The fixture of the main-read cases: real repositories where a ref named origin/main may sit on another commit, with a task worktree that adds one file on main B after A changed docs/guide.md.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { advanceMain, at, branchOf, commitIn, fileOf, gitIn, testerRepos } from '../testing/support.mjs';

export const ISSUE = 7012;

export const REF_KINDS = [
  { name: 'a tag', put: (folder, sha) => gitIn(folder, 'tag', 'origin/main', sha) },
  { name: 'a local branch', put: (folder, sha) => gitIn(folder, 'branch', 'origin/main', sha) },
];

/** Names the task in the open run journal, as a begun task is held in flight. */
export function inFlight(repos, issue, worktree) {
  const text = readFileSync(repos.journal, 'utf8').replace('## State\n', `## State\n\n### ${issue} Task\n- branch: ${branchOf(issue)}\n- worktree: ${worktree}\n`);
  writeFileSync(repos.journal, text);
}

/** The repositories after main moved from A to B with docs/guide.md; answers them with `older`, the commit A, and the worktree of the task, which adds only its own file on B. */
export function taskOnMovedMain(issue = ISSUE) {
  const repos = testerRepos([]);
  const older = gitIn(repos.root, 'rev-parse', 'origin/main');
  advanceMain(repos, 'docs/guide.md', 'guide\n');
  const worktree = join(repos.base, 'example-wt', branchOf(issue).replace(/\//g, '-'));
  gitIn(repos.root, 'worktree', 'add', '-q', '--no-track', '-b', branchOf(issue), worktree, 'origin/main');
  commitIn(worktree, fileOf(issue), 'task line\n', `Add the file of ${issue}`);
  appendFileSync(repos.events, `${JSON.stringify({ ts: at('08'), event: 'begin', issue, branch: branchOf(issue), worktree })}\n`);
  inFlight(repos, issue, worktree);
  return { repos, older, worktree };
}

