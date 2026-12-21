// The kinds of a place on a shared resource: exclusive, shared, short (beside a heavy one for a few minutes), alone (exclusive with no short one beside it) and whole (nothing else on its machine).

import { isCloud } from './cloud/rules.mjs';

const MINUTE = 60 * 1000;

export const SHAREABLE = ['cpu'];
export const SHORT_MINUTES = 3;
export const SHORT_MS = SHORT_MINUTES * MINUTE;
const SHORT_STALE_MS = SHORT_MS + MINUTE;

/** Whether a place on `resource` is exclusive whatever it asked: every resource but the processor and a cloud is. */
export const exclusiveOn = (resource, asked) => !isCloud(resource) && (!SHAREABLE.includes(resource) || asked !== false);

export const isExclusive = (entry) => exclusiveOn(entry.resource, entry.exclusive === true);

export const isShort = (entry) => entry.short === true && !isExclusive(entry);

export const isAlone = (entry) => entry.alone === true && isExclusive(entry);

/** Whether `entry` asks for its whole machine: this computer through an exclusive place on the processor, or a cloud. */
export const isWhole = (entry) => entry.whole === true && (isCloud(entry.resource) || (SHAREABLE.includes(entry.resource) && isExclusive(entry)));

export const kindName = (entry) => (isWhole(entry) ? 'whole' : isAlone(entry) ? 'alone' : isExclusive(entry) ? 'exclusive' : isShort(entry) ? 'short' : 'shared');

/** The expected end, in ms, of `entry` for `minutes` more from `at`; a short place ends at most 3 min after `start`, when it was let in. */
export const endOf = (entry, at, minutes, start = at) => (isShort(entry) ? Math.min(at + minutes * MINUTE, start + SHORT_MS) : at + minutes * MINUTE);

/** Whether a short place let in at `start` has outlived its 3 min and the minute a run has to end its tree. */
export const shortOverdue = (start, now) => now - start > SHORT_STALE_MS;
