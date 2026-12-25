// The review of a pull request in flight as `ready` reads it: whether a pass covers the change at its head, and whether the project requires the verdict.

import { LEAD, reviewOf } from '../../../../owner/merge/review.mjs';
import { readReviewRequired } from '../../../../owner/merge/setting.mjs';
import { readReviewer } from '../../../../owner/review/who.mjs';

/** The answer of `reviewOf` at the head of the pull request with `required`, or `{unfetched}` when origin could not be fetched; throws when it cannot be read. */
export function readVerdict({ root, reads }, { number, head }) {
  const unfetched = reads.fetch();
  if (unfetched) return { unfetched };
  const required = readReviewRequired(root);
  const leadMay = required ? () => readReviewer(root, head).by === LEAD : null;
  return { required, ...reviewOf(root, number, { at: head, leadMay, reads }) };
}
