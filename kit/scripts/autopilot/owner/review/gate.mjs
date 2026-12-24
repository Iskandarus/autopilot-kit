// The gate of ready on the review: with flow.review on, a pass verdict on the current change by whoever the code names, or by the reviewer; a verdict that could not be read asks for the step again, never for a new review.

import { LEAD, reviewOf } from '../merge/review.mjs';
import { readReviewRequired } from '../merge/setting.mjs';
import { readReviewer } from './who.mjs';

const NO_TEXT = 'the error carries no text';

const unread = (reason) => ({ unread: true, reason: reason.replace(/\.$/, '') || NO_TEXT });
const refused = (reason) => ({ unread: false, reason });

/** What the current change of pull request `number` at `head` lacks, as `{unread, reason}`: `unread` true when that could not be read, false for want of a pass verdict; null only when it has one or none is required. */
function lackOf(root, { number, head }) {
  try {
    if (!readReviewRequired(root)) return null;
    const review = reviewOf(root, number, { at: head, leadMay: () => readReviewer(root, head).by === LEAD });
    if (review.reviewed) return null;
    if (review.unread) return unread(review.reason);
    const { by, tier, reason } = readReviewer(root, head);
    const [who, option] = by === LEAD ? ['the Lead', ' --by lead'] : [`the reviewer on the tier ${tier}`, ''];
    return refused(`Pull request #${number} has no pass verdict for its current change: ${review.reason}. It is reviewed by ${who}: ${reason}. Review it, post verdict ${number} pass ${head}${option}, then call ready again.`);
  } catch (error) {
    return unread(error.message);
  }
}

/** Why `pull` does not reach the owner, as `{refusal}`, with `retry` when its verdict could not be read and the step `again` is called again; null when a pass counts or none is required. */
export function reviewRefusal(root, pull, again) {
  const lack = lackOf(root, pull);
  if (!lack) return null;
  return lack.unread ? { refusal: `The review verdict of pull request #${pull.number} could not be read: ${lack.reason}. Call ${again} again.`, retry: true } : { refusal: lack.reason };
}

/** Why no card goes out although every gate passed: the verdict no longer counts, or it could not be read again and the step `again` is called again; null when it still counts. */
export function reviewLostAnswer(root, pull, again) {
  const lack = lackOf(root, pull);
  if (!lack) return null;
  return lack.unread ? { ok: false, retry: true, reason: `The checks passed, but the review verdict of pull request #${pull.number} could not be read again: ${lack.reason}. Call ${again} again.` } : { ok: false, reason: lack.reason };
}
