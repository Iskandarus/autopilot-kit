// The task a push sends: its branch and worktree from the newest begin event of the run journals, and why its worktree cannot be pushed as it is.

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../analyze/read/journal.mjs';
import { cleanTree } from '../gates.mjs';
import { runFolder } from '../run/journal.mjs';
import { MAIN, currentBranch } from '../solo/guard.mjs';

const EVENTS_FILE = /\.events\.jsonl$/;

export function begunTask(root, issue) {
  const folder = runFolder(root);
  if (!existsSync(folder)) return null;
  const files = readdirSync(folder).filter((name) => EVENTS_FILE.test(name)).sort().reverse();
  for (const name of files) {
    const begun = readEvents(join(folder, name)).events.filter((event) => event.event === 'begin' && Number(event.issue) === issue && event.branch && event.worktree);
    if (begun.length > 0) return { branch: String(begun.at(-1).branch), worktree: String(begun.at(-1).worktree) };
  }
  return null;
}

export function worktreeRefusal(issue, task) {
  if (!task) return `Issue ${issue} has no begin event in the run journals: begin it first.`;
  const { branch, worktree } = task;
  if (branch === MAIN) return `Issue ${issue} was begun on ${MAIN}, and push never pushes ${MAIN}.`;
  if (!existsSync(worktree)) return `The worktree ${worktree} of issue ${issue} does not exist.`;
  const current = currentBranch(worktree);
  if (current !== branch) return `The worktree ${worktree} is on ${current || 'a detached HEAD'}, not on the task's branch ${branch}.`;
  if (!cleanTree(worktree)) return `The worktree ${worktree} has uncommitted changes: the author commits them first.`;
  return null;
}
