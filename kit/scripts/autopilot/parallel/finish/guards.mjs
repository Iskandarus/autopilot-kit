// What stops `finish` before it writes anything: a card waiting for the owner, work in flight on the branch of the task, and criteria not yet proved.

import { existsSync } from 'node:fs';
import { run } from '../../shell.mjs';
import { branchPulls, pickedPull } from '../../gh-rest/pulls.mjs';
import { STATUS } from '../project.mjs';
import { doneWhenBullets, isPlainParent } from '../rows/parent.mjs';
import { WORKED_ON } from '../rows/queue.mjs';

const UNTICKED = /^\s*(?:[-*]|\d+[.)])\s+\[ \]/;
const TICKED = /^\s*(?:[-*]|\d+[.)])\s+\[[xX]\]/;
const ANY_PART = [true];

const saysNo = ({ status, timedOut }) => status === 1 && !timedOut;
const MAIN = 'refs/remotes/origin/main';

function branchRef(root, branch) {
  for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
    const found = run('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: root });
    if (found.ok) return ref;
    if (!saysNo(found)) return undefined;
  }
  return null;
}

/** How many commits `branch` holds beyond origin/main: 0 for a branch gone everywhere, null when git cannot say. */
function commitsBeyondMain(root, branch) {
  const ref = branchRef(root, branch);
  if (ref === undefined) return null;
  if (ref === null) return 0;
  const counted = run('git', ['rev-list', '--count', `${MAIN}..${ref}`], { cwd: root });
  const count = Number(counted.stdout.trim());
  return counted.ok && Number.isInteger(count) ? count : null;
}

function noPullRefusal(root, number, branch) {
  const commits = commitsBeyondMain(root, branch);
  if (commits === null) return `The commits of ${branch} beyond origin/main could not be read, so issue ${number} was not finished.`;
  return commits > 0 ? `Issue ${number} has no merged pull request on ${branch}, so it was not finished. Use status cancelled for a task that is dropped.` : null;
}

function branchRefusal(root, number, task) {
  const { branch, worktree } = task;
  const pulls = branchPulls(root, branch);
  if (!pulls) return `The pull requests of ${branch} could not be read, so issue ${number} was not finished.`;
  const pull = pickedPull(pulls);
  if (pull?.state === 'open') return `Issue ${number} has the open pull request #${pull.number} of ${branch}, so it was not finished.`;
  if (!pull) {
    const none = noPullRefusal(root, number, branch);
    if (none) return none;
    return existsSync(worktree) ? `Issue ${number} still has its worktree at ${worktree}, so it was not finished. Remove it with git worktree remove ${worktree} (no force: it takes a worktree with only ignored files such as .scratch/), then call finish again.` : null;
  }
  if (!pull.merged_at) return `Issue ${number} has no merged pull request on ${branch}, so it was not finished. Use status cancelled for a task that is dropped.`;
  if (existsSync(worktree)) return `Issue ${number} still has its worktree at ${worktree}, so it was not finished. The merge removes it: finish a task only once it is gone.`;
  return null;
}

function isPartsBullet(body, line) {
  return isPlainParent(body, ANY_PART) && !TICKED.test(line);
}

function unproved(body, { total, completed }) {
  const bullets = doneWhenBullets(body);
  const open = bullets.filter((line) => UNTICKED.test(line) || isPartsBullet(body, line));
  const lines = open.filter((line) => !isPartsBullet(body, line) || total === 0 || completed !== total);
  const note = lines.some((line) => isPartsBullet(body, line)) ? ` (${total - completed} of ${total} parts are still open)` : '';
  return lines.length === 0 ? null : `${lines.map((line) => line.trim()).join('; ')}${note}`;
}

/** The reason a task is not finished as it stands, or null; `task` is its begin event or null, `read` its issue and `column` its card's column. */
export function finishRefusal(root, number, { task, read, column }) {
  if (column === STATUS.owner) return `Issue ${number} waits for the owner (a card or a question is open), so it was not finished.`;
  const { total, completed } = read.parts;
  const partsClosed = total > 0 && completed === total;
  if (!task && WORKED_ON.includes(column) && !partsClosed) return `Issue ${number} is at work (${column}), so it was not finished.`;
  const branch = task ? branchRefusal(root, number, task) : null;
  if (branch) return branch;
  const left = unproved(read.body, read.parts);
  return left ? `Issue ${number} has unticked criteria: ${left}. Tick them with edit-body once they are proved, then call finish again.` : null;
}
