// A chat alone works on its task branch in the main folder: begin --here switches the main folder to it, done-here brings it back to main after the owner's merge on GitHub and closes the card and the row.

import { config } from '../config/active.mjs';
import { cleanTree } from '../gates.mjs';
import { branchPulls, pickedPull } from '../gh-rest/pulls.mjs';
import { closingPullRequest, issueState } from '../parallel/issues.mjs';
import { STATUS, readCard } from '../parallel/project.mjs';
import { assignBranchRole, moveTask } from '../parallel/tasks.mjs';
import { refExists, runStep } from '../parallel/worktrees.mjs';
import { heldLock, lockText } from '../service/lock.mjs';
import { keep, mainFolderTask, setMainFolderTask, tryRead } from '../service/state.mjs';
import { git, run } from '../shell.mjs';
import { MAIN, awayFromMain, currentBranch } from './guard.mjs';

function pubGetSince(root, before) {
  const changed = config().dependencies.filter(({ files }) => !run('git', ['diff', '--quiet', before, 'HEAD', '--', ...files], { cwd: root }).ok);
  for (const dependency of changed) runStep(root, dependency);
  return changed.length > 0;
}

function switchTo(root, branch) {
  if (refExists(root, `refs/heads/${branch}`)) git(['switch', branch], root);
  else if (refExists(root, `refs/remotes/origin/${branch}`)) git(['switch', '-c', branch, `refs/remotes/origin/${branch}`], root);
  else git(['switch', '--no-track', '-c', branch, 'refs/remotes/origin/main'], root);
}

function beginRefusal({ root, stateDir, stateLock, processes }, branch) {
  const lock = heldLock(stateDir, Date.now(), { take: processes?.take });
  if (lock) return `Not opened here: ${lockText(lock)}. Let that run finish, or open the task in a worktree with begin without --here.`;
  if (!cleanTree(root)) return 'Not opened here: the main folder has uncommitted changes. Commit them on their branch first.';
  const away = currentBranch(root) === branch ? null : awayFromMain(root, stateDir, stateLock);
  return away ? `Not opened here: the main folder is on ${away}. Bring it back to main with done-here first.` : null;
}

export async function beginHere(context, number, branch) {
  const { root, stateDir, stateLock } = context;
  const refusal = beginRefusal(context, branch);
  if (refusal) return { ok: false, reason: refusal };
  git(['fetch', 'origin'], root);
  const before = git(['rev-parse', 'HEAD'], root);
  if (currentBranch(root) !== branch) switchTo(root, branch);
  const kept = keep(() => setMainFolderTask(stateDir, { issue: Number(number), branch }, stateLock));
  const pubGet = pubGetSince(root, before);
  const moved = await moveTask(context, number, 'progress');
  const agent = assignBranchRole(context, number, branch, moved.opened);
  return { ok: true, path: root, here: true, pubGet, ...(agent ? { agent } : {}), ...kept };
}

function pullRequestOf(root, branch) {
  const pull = pickedPull(branchPulls(root, branch) ?? []);
  return pull ? { number: pull.number, open: pull.state === 'open', merged: Boolean(pull.merged_at), head: pull.head.sha } : null;
}

function leaving(root, branch) {
  if (branch === MAIN) return { refusal: 'The main folder is already on main.' };
  if (!branch) return { refusal: 'The main folder has a detached HEAD: switch it to main by hand.' };
  if (!cleanTree(root)) return { refusal: `Not brought back: ${branch} has uncommitted changes. Commit and push them, or drop them, first.` };
  const pull = pullRequestOf(root, branch);
  if (!pull) return { refusal: `Not brought back: ${branch} has no pull request, so deleting it could lose its work. Open one, or switch to main by hand.` };
  if (pull.open) return { refusal: `Not brought back: pull request #${pull.number} of ${branch} is still open. Wait for the owner's merge.` };
  if (!run('git', ['merge-base', '--is-ancestor', `refs/heads/${branch}`, pull.head], { cwd: root }).ok) {
    return { refusal: `Not brought back: ${branch} holds commits that pull request #${pull.number} does not. Push them to a branch of their own, or drop them, first.` };
  }
  return { pull };
}

async function cardAfter(context, issue, { open, pull }) {
  if (open) return { card: 'kept' };
  if (!pull.merged) return { card: 'kept', cardReason: `Pull request #${pull.number} was closed without a merge, so the card stays.` };
  try {
    if (readCard(context.root, issue)?.status === STATUS.done) return { card: 'done' };
    return { card: (await moveTask(context, issue, 'done')).board ? 'moved' : 'unknown' };
  } catch (error) {
    return { card: 'unknown', cardReason: error.message.slice(0, 300) };
  }
}

async function rowAfter({ service }, issue, open) {
  try {
    if (!(await service.roadmap()).some((row) => row.issue === issue)) return { row: 'gone' };
    if (open) return { row: 'kept', rowReason: `Issue ${issue} is still open, so its row stays.` };
    await service.removeRow(issue);
    return { row: 'removed' };
  } catch (error) {
    return { row: 'unknown', rowReason: error.message.slice(0, 300) };
  }
}

async function closeTask(context, issue, pull) {
  if (!issue) return { card: null, row: null };
  let open;
  try {
    open = issueState(context.root, issue).open;
  } catch (error) {
    return { card: 'unknown', row: 'unknown', rowReason: error.message.slice(0, 300) };
  }
  return { ...(await cardAfter(context, issue, { open, pull })), ...(await rowAfter(context, issue, open)) };
}

export async function doneHere(context) {
  const { root, stateDir, stateLock } = context;
  const branch = currentBranch(root);
  const { refusal, pull } = leaving(root, branch);
  if (refusal) return { ok: false, reason: refusal };
  const { value: task, unread } = tryRead(() => mainFolderTask(stateDir, stateLock));
  if (unread) return { ok: false, reason: `Not brought back: ${unread}. Call done-here again.` };
  const issue = task?.branch === branch ? task.issue : closingPullRequest(root, pull.number).issues[0] ?? null;
  const left = git(['rev-parse', 'HEAD'], root);
  git(['switch', MAIN], root);
  const pulled = run('git', ['pull', '--ff-only'], { cwd: root }).ok;
  const deleted = run('git', ['branch', '-D', branch], { cwd: root }).ok;
  const kept = keep(() => setMainFolderTask(stateDir, null, stateLock));
  const pubGet = pubGetSince(root, left);
  return { ok: true, branch, pr: pull.number, issue, pulled, deleted, pubGet, ...(await closeTask(context, issue, pull)), ...kept };
}
