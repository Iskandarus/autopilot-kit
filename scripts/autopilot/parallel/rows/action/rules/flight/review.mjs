// The rules of a row in In review, in their order: the first that answers decides. The approval is taken by the rule of `merge`, the verdict by the one of `ready` and who reviews by `reviewer N`.

import { keptApproval } from '../../../../../owner/merge/step.mjs';
import { reviewerOf } from '../../../../../owner/review/who.mjs';
import { PUSHED } from '../../../../../push/events.mjs';
import { AGENT_ENDED, AGENT_STARTED, DONE, LAUNCHED, isWriters } from '../../../../../shift/launch/passes.mjs';
import { patchIdOf } from '../../../../testing/verdicts.mjs';
import { REVIEWER, merge, review, toLead } from '../../names.mjs';
import { HELD, SENT_BACK, UNREADABLE, afterLast, conflictedSince, endedUnrecorded, torn, unfitWorktree } from './agents.mjs';
import { AFTER_PASS } from './need.mjs';

const SENDS_BACK = ['round', ...SENT_BACK];

const isReviewer = (role) => String(role).split(/\s+/)[0] === REVIEWER;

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

/** Whether the change that failed was pushed again since the fail as another one, so that it waits for a new review. */
function fixedSince({ root, own, pull }, { patch, at } = {}) {
  const last = own().findLast(({ event }) => event === PUSHED);
  if (!patch || !(Date.parse(last?.ts) > Date.parse(at))) return false;
  const current = patchIdOf(root, pull().pull.head);
  return current !== null && current !== patch;
}

function failed(task) {
  const { verdict, reason, failed: fail } = task.verdict();
  return verdict === 'fail' && !fixedSince(task, fail) ? toLead(`triage: ${reason}`) : null;
}

const unreadVerdict = ({ verdict }) => (verdict().unread ? toLead(`its review could not be read: ${verdict().reason}`) : null);

const notRequired = ({ verdict }) => (verdict().reviewed || verdict().required ? null : toLead(`flow.review is off, so its review is not recorded: ${verdict().reason}`));

const NO_ROLE = 'unknown';
const mayReview = (role) => isReviewer(role) || role === NO_ROLE;

/** Who handed a review back since the change was last pushed, or, with no verdict at all on the pull request, by a line ended by hand; null for nobody. */
function reviewerBack(task) {
  const back = afterLast(task.own(), [PUSHED, 'test_take']).findLast(({ event, role, outcome }) => event === AGENT_ENDED && isReviewer(role) && outcome === DONE);
  if (back) return `the reviewer ${back.agent}`;
  const byHand = task.verdict().verdict ? null : endedUnrecorded(task, mayReview);
  if (!byHand) return null;
  return byHand.role === NO_ROLE ? 'an agent whose ended line names no role, maybe the reviewer,' : `the reviewer ${byHand.id}`;
}

/** A review handed back with no verdict that covers the change: its findings wait for the triage. */
function reviewedNotTriaged(task) {
  if (task.verdict().reviewed) return null;
  const reviewer = reviewerBack(task);
  return reviewer ? toLead(`${reviewer} handed its review back and no verdict covers the change: triage it and post the verdict`) : null;
}

function noPatch({ root, pull, verdict }) {
  if (verdict().reviewed || patchIdOf(root, pull().pull.head)) return null;
  return toLead(`the change of the pull request ${pull().pull.number} against origin/main is empty or cannot be read, so no verdict can cover it`);
}

function toReview({ root, pull, verdict }) {
  if (verdict().reviewed) return null;
  const { by, tier, reason } = reviewerOf(root, pull().pull.head);
  const why = verdict().verdict === 'fail' ? 'the change differs from the one that failed: review it again' : verdict().reason;
  return review(by, `${why}; ${reason}${tier ? ` (tier ${tier})` : ''}`);
}

export const REVIEW = [
  ...UNREADABLE, ...HELD, torn, unfitWorktree, conflictedSince([]), notPushed, noPull, otherHead, approved,
  unfetched, failed, unreadVerdict, notRequired, reviewedNotTriaged, noPatch, toReview, ...AFTER_PASS,
];
