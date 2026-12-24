// The gate of ready on the review: with flow.review on, a pass verdict on the current change by whoever the code names, or by the reviewer; a verdict that could not be read asks for the step again, never for a new review.

import { LEAD, reviewOf } from '../merge/review.mjs';
import { reviewRequired } from '../merge/setting.mjs';
import { reviewerOf } from './who.mjs';

/** What the current change of pull request `number` at `head` lacks: `{unread}` when that could not be read, `{refusal}` for want of a pass verdict, `{}` when it has one or none is required. */
function lackOf(root, { number, head }) {
  try {
    if (!reviewRequired(root)) return {};
    const review = reviewOf(root, number, { at: head, leadMay: () => reviewerOf(root, head).by === LEAD });
    if (review.reviewed) return {};
    if (review.unread) return { unread: review.reason };
    const { by, tier, reason } = reviewerOf(root, head);
    const [who, option] = by === LEAD ? ['the Lead', ' --by lead'] : [`the reviewer on the tier ${tier}`, ''];
    return { refusal: `Pull request #${number} has no pass verdict for its current change: ${review.reason}. It is reviewed by ${who}: ${reason}. Review it, post verdict ${number} pass ${head}${option}, then call ready again.` };
  } catch (error) {
    return { unread: error.message };
  }
}

/** Why `pull` does not reach the owner, as `{refusal}`, with `retry` when its verdict could not be read and the step `again` is called again; null when a pass counts or none is required. */
export function reviewRefusal(root, pull, again) {
  const { unread, refusal } = lackOf(root, pull);
  if (unread) return { refusal: `The review verdict of pull request #${pull.number} could not be read: ${unread}. Call ${again} again.`, retry: true };
  return refusal ? { refusal } : null;
}

/** Why no card goes out although every gate passed: the verdict no longer counts, or it could not be read again and the step `again` is called again; null when it still counts. */
export function reviewLostAnswer(root, pull, again) {
  const { unread, refusal } = lackOf(root, pull);
  if (unread) return { ok: false, retry: true, reason: `The checks passed, but the review verdict of pull request #${pull.number} could not be read again: ${unread}. Call ${again} again.` };
  return refusal ? { ok: false, reason: refusal } : null;
}
