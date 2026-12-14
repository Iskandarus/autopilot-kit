// A merge the owner made on GitHub itself sends no event: next finds it by a roadmap row whose issue is closed and whose branch has a merged pull request, and ends the task as a Merge in the bot does.
// The row goes last, since it is all that says the work is still to do: a task that failed on the way keeps it, and the next next does every step again.

import { branchPulls, pickedPull } from '../../gh-rest/pulls.mjs';
import { markTask } from '../../leftovers/marks.mjs';
import { begunTask } from '../../push/task.mjs';
import { clearPostedOf, keep, updateState } from '../../service/state.mjs';
import { mergeKey, setCarried } from '../../service/state/carried.mjs';
import { run } from '../../shell.mjs';
import { dropRow, finishCard } from '../tasks.mjs';
import { refExists } from '../worktrees.mjs';
import { closedKeys, logMerged, tidyFolders } from './tidy.mjs';

/** The pull request that merged `branch` as `{pr, sha, head}`, or null when its newest open one, else its newest, is not merged. */
function mergedPull(root, branch) {
  const pulls = branchPulls(root, branch);
  if (!pulls) throw new Error(`The pull requests of ${branch} could not be read, so nothing of the task was tidied up.`);
  const pull = pickedPull(pulls);
  return pull?.merged_at ? { pr: pull.number, sha: pull.merge_commit_sha ?? null, head: pull.head.sha } : null;
}

const holds = (root, head, branch) => run('git', ['merge-base', '--is-ancestor', branch, head], { cwd: root }).ok;

/** Why the worktree and the branch stay, as `{path, reason}`, or null when the merged pull request holds every commit of the branch; its head is fetched once when it may be unknown here. */
function unmergedWork(root, { branch, worktree }, { pr, head }) {
  if (!refExists(root, `refs/heads/${branch}`) || holds(root, head, branch)) return null;
  if (!run('git', ['fetch', 'origin', `refs/pull/${pr}/head`], { cwd: root }).ok) throw new Error(`The head of pull request #${pr} could not be fetched, so whether it holds every commit of ${branch} is not known.`);
  if (holds(root, head, branch)) return null;
  return { path: worktree, reason: `${branch} holds commits that pull request #${pr} does not, so its worktree and branch stay.` };
}

function forgetMarks({ stateDir, stateLock }, issue) {
  clearPostedOf(stateDir, issue, stateLock, (data) => {
    delete data.handedOver[issue];
  });
}

function keepReport({ stateDir, stateLock }, entry) {
  const carried = { kind: 'merge', at: new Date().toISOString(), reports: { merged: [entry] } };
  keep(() => updateState(stateDir, (data) => setCarried(data, new Map([[mergeKey(entry.pr), carried]])), stateLock));
}

async function removeRow(context, issue) {
  if (!(await dropRow(context, issue))) throw new Error(`The row of issue ${issue} did not leave the roadmap.`);
}

/** Ends the task and answers its entry of `merged`; throws at the first step that fails, with the row in its place. */
async function endTask(context, issue, task, pull) {
  const { root } = context;
  forgetMarks(context, issue);
  const folders = tidyFolders(root, task.branch, () => unmergedWork(root, task, pull));
  const ledger = markTask(issue, { lock: context.ledgerLock });
  const { agent } = finishCard(context, issue);
  logMerged(root, issue, pull.pr);
  const entry = { pr: pull.pr, issue, sha: pull.sha, ...folders, ...closedKeys(agent, ledger), onGitHub: true };
  keepReport(context, entry);
  await removeRow(context, issue);
  return entry;
}

const failureOf = (issue, pull, error) => ({ id: null, kind: 'merge', issue, ...(pull ? { pr: pull.pr } : {}), onGitHub: true, reason: error.message.replace(/\s+/g, ' ').slice(0, 300) });

const isMergedIssue = (merged, issue) => merged.some((entry) => entry.issue === issue && !entry.stillOpen);

/** Puts the entry of a task merged on GitHub into `ended`, and answers whether the row is one of a closed issue with nothing merged, which the caller drops. */
async function endRow(context, issue, { merged, mergesLeft }, ended) {
  const isLeft = (key, value) => mergesLeft.some((event) => event[key] === value);
  if (isLeft('issue', issue)) return false;
  let pull = null;
  try {
    if (isMergedIssue([...merged, ...ended.merged], issue)) {
      await dropRow(context, issue);
      return false;
    }
    const task = begunTask(context.root, issue);
    pull = task && mergedPull(context.root, task.branch);
    if (!pull) return true;
    if (isLeft('pr', pull.pr)) return false;
    if ([...merged, ...ended.merged].some(({ pr }) => pr === pull.pr)) await dropRow(context, issue);
    else ended.merged.push(await endTask(context, issue, task, pull));
  } catch (error) {
    ended.failed.push(failureOf(issue, pull, error));
  }
  return false;
}

/** Ends the tasks of the `closed` rows that were merged on GitHub, into the lists `merged` and `failed` of `ended`, and answers the rest of the rows; one of `done.merged` loses only its row, and one whose merge event is in `done.mergesLeft` is left to that event. */
export async function endMergedOnGitHub(context, closed, done, ended) {
  const rest = [];
  for (const row of closed) {
    if (await endRow(context, Number(row.issue), done, ended)) rest.push(row);
  }
  return rest;
}
