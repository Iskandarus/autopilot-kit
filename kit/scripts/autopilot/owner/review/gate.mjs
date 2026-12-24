// The gate of ready on the review: with flow.review on, a pass verdict on the current change by whoever the code names, or by the reviewer.

import { LEAD, reviewOf } from '../merge/review.mjs';
import { reviewRequired } from '../merge/setting.mjs';
import { reviewerOf } from './who.mjs';

/** Why pull request `number` at `head` does not reach the owner for want of a pass verdict, or null when it has one or none is required. */
export function reviewRefusal(root, { number, head }) {
  if (!reviewRequired(root)) return null;
  const review = reviewOf(root, number, { at: head, leadMay: () => reviewerOf(root, head).by === LEAD });
  if (review.reviewed) return null;
  const { by, tier, reason } = reviewerOf(root, head);
  const [who, option] = by === LEAD ? ['the Lead', ' --by lead'] : [`the reviewer on the tier ${tier}`, ''];
  return `Pull request #${number} has no pass verdict for its current change: ${review.reason}. It is reviewed by ${who}: ${reason}. Review it, post verdict ${number} pass ${head}${option}, then call ready again.`;
}

/** Why no card goes out although every gate passed: the verdict no longer counts, or it could not be read again and the step `again` is called again; null when it still counts. */
export function reviewLostAnswer(root, pull, again) {
  try {
    const reason = reviewRefusal(root, pull);
    return reason && { ok: false, reason };
  } catch (error) {
    return { ok: false, retry: true, reason: `The checks passed, but the review verdict of pull request #${pull.number} could not be read again: ${error.message}. Call ${again} again.` };
  }
}
