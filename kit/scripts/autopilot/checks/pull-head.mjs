// Whether the worktree ready checks stands on the head of the pull request the owner merges, and the wait for a GitHub that still shows the head before the last push.

import { pullRead } from '../gh-rest/pulls.mjs';
import { git } from '../shell.mjs';
import { OBJECT_ID } from './record.mjs';
import { gitAnswer } from './reuse.mjs';

const READ_AGAIN_MS = 5000;
const READS_AGAIN = 3;

const short = (commit) => commit.slice(0, 12);

const pushedHead = (folder, branch) => gitAnswer(['rev-parse', `refs/remotes/origin/${branch}`], folder);

const fetched = (folder) => gitAnswer(['fetch', 'origin'], folder) !== null;

const isAncestor = (folder, older, newer) => gitAnswer(['merge-base', '--is-ancestor', older, newer], folder) !== null;

function showsPushed(root, { open, branch, head }) {
  const pushed = pushedHead(root, branch);
  return !open || !OBJECT_ID.test(head ?? '') || !OBJECT_ID.test(pushed ?? '') || pushed === head;
}

/** The pull request once GitHub shows the head `origin/<branch>` has here: read again up to 3 times, 5 s apart on `clock`, while an open one shows another. */
export async function settledPull(root, pr, { sleep }) {
  let pull = pullRead(root, pr);
  if (showsPushed(root, pull) || !fetched(root)) return pull;
  for (let again = 0; again < READS_AGAIN && !showsPushed(root, pull); again += 1) {
    await sleep(READ_AGAIN_MS);
    pull = pullRead(root, pr);
  }
  return pull;
}

/** Why `ready` of issue `number` refuses the worktree `path`: its commit is not the head of `pull`; null when it is, or when that head is no full object id. */
export function headRefusal(root, path, pull, number) {
  if (!OBJECT_ID.test(pull.head ?? '')) return null;
  const commit = git(['rev-parse', 'HEAD'], path);
  if (commit === pull.head) return null;
  const upToDate = fetched(path);
  const at = `The worktree ${path} is at ${short(commit)}`;
  const head = `the head of pull request #${pull.number}`;
  const shown = short(pull.head);
  const push = path === root ? 'push the branch' : `run push ${number}`;
  if (upToDate && pushedHead(path, pull.branch) === commit) return `${at}, which origin/${pull.branch} holds, but GitHub still shows ${shown} as ${head}: call ready again in a minute.`;
  if (isAncestor(path, pull.head, commit)) return `${at}, ahead of ${head}, ${shown}: ${push}, then call ready again.`;
  if (isAncestor(path, commit, pull.head)) return `${at}, behind ${head}, ${shown}: run git merge --ff-only ${shown} in it, then call ready again.`;
  return `${at}, and ${head} is ${shown}, neither ahead of the other: ${push} when the branch was rewritten here, else bring the worktree to that head, then call ready again.`;
}
