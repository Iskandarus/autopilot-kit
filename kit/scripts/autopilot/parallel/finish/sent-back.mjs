// A Send back the owner pressed, its words posted before its card is read or written: on a task whose issue is closed, as a merge on GitHub leaves it, the merged pull request tidied as a merge is and the issue opened again; and the row the roadmap no longer holds.

import { pullRead } from '../../gh-rest/pulls.mjs';
import { commentOnce, issueState, issueView, reopenIssue } from '../issues.mjs';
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

/** Posts the words of the event, on a closed issue after its merged pull request is tidied and before the issue is opened again; answers the entry of `merged` when that pull request was merged, else null; throws at the first step that fails. */
export function reopenSentBack({ root }, event) {
  if (issueState(root, event.issue).open) {
    postWords(root, event);
    return null;
  }
  const folders = event.pr ? tidyMerged(root, event.pr) : null;
  postWords(root, event);
  reopenIssue(root, event.issue);
  if (!folders) return null;
  return { pr: event.pr, issue: event.issue, sha: null, ...folders, stillOpen: true, status: 'todo', mergedBefore: true, sentBack: true };
}

/** Adds the row of the issue at the top of the roadmap, as a task sent back to Todo; throws when the service refuses it. */
export async function addSentBackRow({ root, service }, issue) {
  await service.addRow({ issue, title: issueView(root, issue).title, position: 1, status: 'todo', reason: SENT_BACK_REASON });
}
