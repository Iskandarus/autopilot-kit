// What the review verdicts on a pull request say about its change now: the newest verdict counts, and a pass only for the patch id it names.

import { issuePath, restPages } from '../../gh-rest/rest.mjs';
import { pullRead } from '../../gh-rest/pulls.mjs';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';

const VERDICT = /^Review verdict: (pass|fail)[ \t]*$/m;
const PATCH_LINE = /^Patch: ([0-9a-f]{40})[ \t]*$/m;
export const DIFFERS = 'the change differs from the reviewed one: review it again';

const unreviewed = (reason, found = {}) => ({ reviewed: false, reason, ...found });

/** The newest comment that claims a verdict, read as `{verdict, patch}`; patch is null when the comment names none. */
export function newestVerdict(comments) {
  const claimed = comments.findLast((comment) => VERDICT.test(comment.body ?? ''));
  if (!claimed) return null;
  return { verdict: VERDICT.exec(claimed.body)[1], patch: PATCH_LINE.exec(claimed.body)?.[1] ?? null };
}

/** Whether the pull request's current change is reviewed: `{reviewed, verdict, reason}`, the reason set when it is not. */
export function reviewOf(root, number) {
  const found = newestVerdict(restPages(root, issuePath(number, '/comments')));
  if (!found) return unreviewed('no review verdict on the pull request: review it');
  if (!found.patch) return unreviewed('the newest verdict names no patch: review it again', { verdict: found.verdict });
  if (found.verdict === 'fail') return unreviewed('the newest verdict is fail: fix it and review it again', { verdict: 'fail' });
  const current = patchIdOf(root, pullRead(root, number).head);
  if (!current) return unreviewed('the patch of the change cannot be read: fetch the head', { verdict: 'pass' });
  return current === found.patch ? { reviewed: true, verdict: 'pass', reason: null } : unreviewed(DIFFERS, { verdict: 'pass' });
}
