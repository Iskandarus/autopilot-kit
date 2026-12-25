// The rules of a row in In review, in their order: the first that answers decides. The approval is taken by the rule of `merge`, the verdict by the one of `ready` and who reviews by `reviewer N`.

import { keptApproval } from '../../../../../owner/merge/step.mjs';
import { reviewerOf } from '../../../../../owner/review/who.mjs';
import { PUSHED } from '../../../../../push/events.mjs';
import { AGENT_ENDED, AGENT_STARTED, DONE, LAUNCHED, isWriters } from '../../../../../shift/launch/passes.mjs';
import { patchIdOf } from '../../../../testing/verdicts.mjs';
import { REVIEWER, merge, review, toLead } from '../../names.mjs';
import { HELD, UNREADABLE, afterLast, conflictedSince, torn, unfitWorktree } from './agents.mjs';
import { AFTER_PASS } from './need.mjs';

const SENDS_BACK = ['round', 'reopen', 'sent_back'];

const sendsBack = ({ event }) => SENDS_BACK.includes(event);
const showsWork = (event) => event.event === 'begin' || [LAUNCHED, AGENT_STARTED].some((name) => isWriters(name)(event));

/** Work on the task no push has sent yet: after its last push, or with none recorded after its first pass, which `otherHead` compares with the pull request. */
export function notPushed({ row, own }) {
  const pushed = own().some(({ event }) => event === PUSHED);
  const back = afterLast(own(), [PUSHED]).find((event) => sendsBack(event) || (pushed && showsWork(event)));
  if (!back) return null;
  return toLead(`no push is recorded after the event ${back.event} of its work: finish that work, then push ${row.issue}`);
}

function noPull({ pull }) {
  const { lack } = pull();
  return lack ? toLead(lack) : null;
}

const short = (commit) => commit.slice(0, 7);

function otherHead({ row, pull, head }) {
  const { number, head: shown } = pull().pull;
  return shown === head() ? null : toLead(`its worktree is at ${short(head())} and the pull request ${number} at ${short(shown)}: push ${row.issue}`);
}

function approved({ row, context, pull }) {
  const { pull: found } = pull();
  const kept = keptApproval(context, Number(row.issue), found);
  if (!kept) return null;
  if (kept.refusal) return toLead(`merge does not take the approval kept for the pull request ${found.number}: ${kept.refusal.reason}`);
  return merge(`ready approved the pull request ${found.number} at its head for a merge by the session`);
}

function unfetched({ verdict }) {
  const failure = verdict().unfetched;
  return failure ? toLead(`origin could not be fetched, so what the verdict covers is not known: ${failure}`) : null;
}

const failed = ({ verdict }) => (verdict().verdict === 'fail' ? toLead(`triage: ${verdict().reason}`) : null);

const unreadVerdict = ({ verdict }) => (verdict().unread ? toLead(`its review could not be read: ${verdict().reason}`) : null);

const notRequired = ({ verdict }) => (verdict().reviewed || verdict().required ? null : toLead(`flow.review is off, so its review is not recorded: ${verdict().reason}`));

/** A reviewer that handed its work back since the change was last pushed, with no verdict on it: its findings wait for the triage. */
function reviewedNotTriaged({ own, verdict }) {
  if (verdict().reviewed) return null;
  const back = afterLast(own(), [PUSHED, 'test_take']).findLast(({ event, role, outcome }) => event === AGENT_ENDED && role === REVIEWER && outcome === DONE);
  return back ? toLead(`the reviewer ${back.agent} handed its review back and no verdict covers the change: triage it and post the verdict`) : null;
}

function noPatch({ root, pull, verdict }) {
  if (verdict().reviewed || patchIdOf(root, pull().pull.head)) return null;
  return toLead(`the change of the pull request ${pull().pull.number} against origin/main is empty or cannot be read, so no verdict can cover it`);
}

function toReview({ root, pull, verdict }) {
  if (verdict().reviewed) return null;
  const { by, tier, reason } = reviewerOf(root, pull().pull.head);
  return review(by, `${verdict().reason}; ${reason}${tier ? ` (tier ${tier})` : ''}`);
}

export const REVIEW = [
  ...UNREADABLE, ...HELD, torn, unfitWorktree, conflictedSince([]), notPushed, noPull, otherHead, approved,
  unfetched, failed, unreadVerdict, notRequired, reviewedNotTriaged, noPatch, toReview, ...AFTER_PASS,
];
