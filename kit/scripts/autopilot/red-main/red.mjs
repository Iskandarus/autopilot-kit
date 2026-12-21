// What a red baseline does about merges by the session: the one merge since the last green commit is reverted when the session made it, any other red main with a merge by the session in it pauses those merges and asks the owner, and one whose merges are all the owner's is left as it was.

import { reasonOf } from '../issues/args.mjs';
import { mergedAutoMerge } from '../owner/merge/setting.mjs';
import { pauseMerges, pauseOf } from './pause.mjs';
import { isRevertSubject, openRevert } from './revert.mjs';
import { withMerger } from './since.mjs';

function pauseReason(since, merges) {
  if (since.unread) return `the merges since the last green commit cannot be read: ${since.unread}`;
  if (since.green === null) return `main is red and no green commit is known among its last ${merges.length} commits`;
  if (merges.length > 1) return `main is red after ${merges.length} merges since the last green commit`;
  if (merges[0].auto === null) return `main is red after pull request #${merges[0].pr}, whose labels cannot be read`;
  return 'main is red after the revert of a merge by the session';
}

const revertible = (since, [merge, ...more]) => since.green !== null && !since.unread && more.length === 0 && merge.auto === true && !isRevertSubject(merge.subject);

/** The keys a red baseline of `sha` adds to its answer: `{}` as before, `{red, revert}` for the revert opened, `{red, paused, reason}` for a pause. */
export async function redMain(context, { sha, since, failures }) {
  try {
    if (!mergedAutoMerge(context.root).enabled) return {};
    const merges = withMerger(context.root, since.merges);
    if (!since.unread && merges.every(({ auto }) => auto === false)) return {};
    const red = { sha, failures, merges };
    if (pauseOf(context) || !revertible(since, merges)) return await pauseMerges(context, { ...red, reason: pauseReason(since, merges) });
    const { revert, reason, ...kept } = openRevert(context, { merge: merges[0], failures });
    return revert ? { red: true, revert, ...kept } : await pauseMerges(context, { ...red, reason });
  } catch (error) {
    return { red: true, paused: false, reason: `whether a merge by the session made main red cannot be told: ${reasonOf(error)}` };
  }
}
