// A Send back the owner pressed, its words posted before its card or what closed its issue is read: on a task whose issue is closed, as a merge on GitHub leaves it, the merged pull request tidied as a merge is and the issue opened again, unless another pull request than the one it names closed it; and the row the roadmap no longer holds.

import { pullRead } from '../../gh-rest/pulls.mjs';
import { closingPullOf, commentOnce, issueState, issueView, reopenIssue } from '../issues.mjs';
import { tidyFolders } from './tidy.mjs';
import { unmergedWork } from './unmerged.mjs';

const SENT_BACK_REASON = 'Sent back by the owner.';

/** Posts the owner's words of the event once, whatever retries come. */
export const postWords = (root, event) => commentOnce(root, event.issue, `Owner: send back (in Russian):\n\n${event.data.text}`, `event ${event.id}`);

function tidyMerged(root, pr) {
  const pull = pullRead(root, pr);
  if (!pull.merged) return null;
  return tidyFolders(root, pull.branch, () => unmergedWork(root, pull.branch, { pr, head: () => pull.head }));
}

function otherCloser(root, { issue, pr }) {
  if (!pr) return null;
  const closer = closingPullOf(root, issue);
  return closer !== null && closer !== Number(pr) ? closer : null;
}

function keepClosed(root, event, closedBy) {
  commentOnce(root, event.issue, `The send back of PR #${event.pr} came after PR #${closedBy} closed this issue, so the issue stays closed.`, `event ${event.id} closed by`);
  return { closedBy };
}

const NO_FIRST_TRY = { merged: null, keep: () => {} };

/** Posts the words of the event first; a closed issue that another pull request than the event's closed stays closed with a line naming it in `closedBy`, any other is opened again after its merged pull request is tidied, with the entry of `merged` when that pull request was merged, handed to `firstTry.keep` before the reopen; an open issue answers the `firstTry.merged` an earlier try kept; throws at the first step that fails. */
export function reopenSentBack({ root }, event, firstTry = NO_FIRST_TRY) {
  const { open } = issueState(root, event.issue);
  postWords(root, event);
  if (open) return firstTry.merged ? { merged: firstTry.merged } : {};
  const closedBy = otherCloser(root, event);
  if (closedBy !== null) return keepClosed(root, event, closedBy);
  const folders = event.pr ? tidyMerged(root, event.pr) : null;
  const merged = folders ? { pr: event.pr, issue: event.issue, sha: null, ...folders, stillOpen: true, status: 'todo', mergedBefore: true, sentBack: true } : null;
  if (merged) firstTry.keep(merged);
  reopenIssue(root, event.issue);
  return merged ? { merged } : {};
}

/** Adds the row of the issue at the top of the roadmap, as a task sent back to Todo; throws when the service refuses it. */
export async function addSentBackRow({ root, service }, issue) {
  await service.addRow({ issue, title: issueView(root, issue).title, position: 1, status: 'todo', reason: SENT_BACK_REASON });
}
