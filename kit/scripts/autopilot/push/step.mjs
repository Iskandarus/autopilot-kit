// The push step: one call takes a task from its author's hand-back to In review, its branch on origin/main, pushed, and its pull request open.

import { existsSync, readFileSync } from 'node:fs';
import { moveTask } from '../parallel/tasks.mjs';
import { logEvent, logOwnerEvent } from '../run/events.mjs';
import { fetchBranch, pushBranch, rebaseOnMain } from './branch.mjs';
import { pushedIssue } from './cases.mjs';
import { PUSHED, PUSH_CONFLICT } from './events.mjs';
import { createPull, openPull } from './pull.mjs';
import { begunTask, worktreeRefusal } from './task.mjs';

const FLAGS = { '--title': 'title', '--body-file': 'bodyFile' };
const USAGE = 'push <issue> [--title <title> --body-file <file>]';

function parseArgs([number, ...rest]) {
  if (!/^[1-9]\d*$/.test(number ?? '')) return { error: `Name the issue by its number: ${USAGE}.` };
  const flags = {};
  for (let at = 0; at < rest.length; at += 2) {
    const name = FLAGS[rest[at]];
    if (!name || rest[at + 1] === undefined) return { error: `push takes only --title and --body-file, each with its value: ${USAGE}.` };
    flags[name] = rest[at + 1];
  }
  return { issue: Number(number), ...flags };
}

function newPullText({ title, bodyFile }) {
  if (!title?.trim() || !bodyFile) return { refusal: 'The branch has no open pull request: give --title and --body-file, with the body written by .github/pull_request_template.md.' };
  if (!existsSync(bodyFile)) return { refusal: `The body file ${bodyFile} does not exist.` };
  return { text: { title: title.trim(), body: readFileSync(bodyFile, 'utf8') } };
}

function pullOf(worktree, branch, open, text) {
  if (open) return { ...open, created: false };
  try {
    return { ...createPull(worktree, branch, text), created: true };
  } catch (error) {
    return { failed: `The branch is pushed, but the pull request was not opened: ${error.message.slice(0, 500)} Call push again.` };
  }
}

/** Logs what the push did; an event that cannot be written is a warning, and the push goes on. */
const note = (root, event, data) => logOwnerEvent(() => logEvent(root, event, data), `${event} event of issue ${data.issue}`, 'The push goes on all the same.');

export async function pushStep(context, args) {
  const parsed = parseArgs(args);
  if (parsed.error) return { ok: false, reason: parsed.error };
  const { issue } = parsed;
  const task = begunTask(context.root, issue);
  const refusal = worktreeRefusal(issue, task);
  if (refusal) return { ok: false, reason: refusal };
  const { branch, worktree } = task;
  const open = openPull(worktree, branch);
  const fresh = open ? {} : newPullText(parsed);
  if (fresh.refusal) return { ok: false, reason: fresh.refusal };
  const fetched = fetchBranch(worktree, branch);
  if (fetched.refusal) return { ok: false, reason: fetched.refusal };
  const rebase = rebaseOnMain(worktree);
  if (rebase.conflict) {
    note(context.root, PUSH_CONFLICT, { issue, files: rebase.conflict });
    return { ok: false, conflict: true, files: rebase.conflict, reason: `The rebase on origin/main conflicts in ${rebase.conflict.join(', ')}. It was aborted and nothing was pushed: run a conflict round.` };
  }
  if (rebase.failed) return { ok: false, reason: rebase.failed };
  const push = pushBranch(worktree, branch, fetched.remote);
  if (push.failed) return { ok: false, rebased: rebase.rebased, reason: push.failed };
  const pull = pullOf(worktree, branch, open, fresh.text);
  if (pull.failed) return { ok: false, retry: true, rebased: rebase.rebased, pushed: push.pushed, reason: pull.failed };
  note(context.root, PUSHED, { issue, pr: pull.pr, head: push.head, branch });
  const done = { pr: pull.pr, url: pull.url, rebased: rebase.rebased, pushed: push.pushed, created: pull.created };
  const { url, cases } = pushedIssue(context.root, worktree, issue);
  const moved = await moveTask(context, String(issue), 'review', undefined, { url });
  if (!moved.board) return { ok: false, retry: true, ...done, reason: 'The branch is pushed and the pull request is open, but the card did not move to In review. Call push again.' };
  return { ok: true, ...done, ...cases };
}
