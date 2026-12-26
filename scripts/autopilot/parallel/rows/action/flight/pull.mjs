// The open pull request of a task in flight: the one its last push logged, read by its number, or with none logged the only open one of its branch.

import { branchPulls } from '../../../../gh-rest/pulls.mjs';
import { pullFrom, pullOf } from '../../../../owner/merge/github.mjs';
import { MAIN } from '../../../../solo/guard.mjs';
import { PUSHED } from '../../../../push/events.mjs';

function listedPull(root, branch) {
  const listed = branchPulls(root, branch);
  if (!listed) return { lack: `the pull requests of ${branch} cannot be listed` };
  const open = listed.map(pullFrom).filter((pull) => pull.open);
  if (open.length === 1) return { pull: open[0] };
  return { lack: open.length === 0 ? `${branch} has no open pull request` : `${branch} has several open pull requests: ${open.map(({ number }) => number).join(', ')}` };
}

function lackOf({ number, open, merged, base, fork, branch: from }, branch) {
  if (!open) return `the pull request ${number} is ${merged ? 'merged' : 'closed'}`;
  if (fork || from !== branch) return `the pull request ${number} comes from ${fork ? 'a fork' : from}, not from ${branch}`;
  return base === MAIN ? null : `the pull request ${number} goes into ${base}, not into ${MAIN}`;
}

/** The pull request of `branch` by the `events` of its task as `{pull}`, or what is wrong with it as `{lack}`; throws when the one logged cannot be read. */
export function pullOfTask(root, events, branch) {
  const logged = events.findLast((event) => event.event === PUSHED && event.branch === branch);
  const found = logged ? { pull: pullOf(root, logged.pr) } : listedPull(root, branch);
  if (found.lack) return found;
  const lack = lackOf(found.pull, branch);
  return lack ? { lack } : found;
}
