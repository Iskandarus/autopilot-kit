// Whether the worktree ready checks stands on the head of the pull request the owner merges, the wait for a GitHub that still shows the head before the last push, and the look at that head again once the checks passed.

import { pullRead } from '../gh-rest/pulls.mjs';
import { git } from '../shell.mjs';
import { OBJECT_ID } from './record.mjs';
import { gitAnswer } from './reuse.mjs';

const READ_AGAIN_MS = 5000;
const READS_AGAIN = 3;

export const short = (commit) => commit.slice(0, 12);

/** The form of a head a ready card names: the service takes no other. */
export const CARD_HEAD = /^[0-9a-f]{40}$/;

const pushedHead = (folder, branch) => gitAnswer(['rev-parse', `refs/remotes/origin/${branch}`], folder);

const fetched = (folder) => gitAnswer(['fetch', 'origin'], folder) !== null;

const isAncestor = (folder, older, newer) => gitAnswer(['merge-base', '--is-ancestor', older, newer], folder) !== null;

/** The commit `origin/<branch>` has in `folder` while an open pull request shows another head; null when they agree or either is no full object id. */
function unshownCommit(folder, { open, branch, head }) {
  if (!open || !OBJECT_ID.test(head ?? '')) return null;
  const pushed = pushedHead(folder, branch);
  return OBJECT_ID.test(pushed ?? '') && pushed !== head ? pushed : null;
}

/** The pull request once GitHub shows the head `origin/<branch>` has here, read again up to 3 times, 5 s apart on `clock`, and at once for a head no card can name; `unshown` is the commit it still does not show, else null. */
export async function settledPull(root, pr, { sleep }) {
  let pull = pullRead(root, pr);
  if (!CARD_HEAD.test(pull.head ?? '')) return { ...pull, unshown: null };
  let unshown = unshownCommit(root, pull);
  if (unshown && fetched(root)) {
    unshown = unshownCommit(root, pull);
    for (let again = 0; again < READS_AGAIN && unshown; again += 1) {
      await sleep(READ_AGAIN_MS);
      pull = pullRead(root, pr);
      unshown = unshownCommit(root, pull);
    }
  }
  return { ...pull, unshown };
}

/** The commit that took the place of `checked` as the head of pull request `pr`, on GitHub or in `origin/<branch>` here; null when none did or `checked` is no full object id; throws when the pull request cannot be read. */
export function replacedHead(root, pr, checked) {
  if (!OBJECT_ID.test(checked ?? '')) return null;
  const pull = pullRead(root, pr);
  if (pull.head !== checked) return pull.head;
  const pushed = pushedHead(root, pull.branch);
  return OBJECT_ID.test(pushed ?? '') && pushed !== checked ? pushed : null;
}

/** Why `ready` refuses a worktree at the head GitHub shows: `origin/<branch>` is at another commit here; null when it is not. */
function unshownRefusal(path, pull) {
  const unshown = pull.unshown ?? unshownCommit(path, pull);
  return unshown && `GitHub shows ${short(pull.head)} as the head of pull request #${pull.number}, but origin/${pull.branch} is at ${short(unshown)} here: call ready again in a minute.`;
}

/** Why `ready` of issue `number` refuses the worktree `path`: its commit or `origin/<branch>` is not the head of `pull`; null when both are, or when that head is no full object id. */
export function headRefusal(root, path, pull, number) {
  if (!OBJECT_ID.test(pull.head ?? '')) return null;
  const commit = git(['rev-parse', 'HEAD'], path);
  if (commit === pull.head) return unshownRefusal(path, pull);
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
