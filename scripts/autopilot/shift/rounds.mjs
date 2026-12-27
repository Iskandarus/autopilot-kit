// The rounds of a task, each pass back to an agent after its first author hand-back or a revert of its merge: logged with its kind, and held at three until the owner acts.

import { readEvents } from '../analyze/read/journal.mjs';
import { config } from '../config/active.mjs';
import { logEvent } from '../run/events.mjs';
import { currentJournal, eventsPathOf, writeTaskLines } from '../run/journal.mjs';
import { hasLaunch, lastPass } from './launch/passes.mjs';

export const ROUND_KINDS = ['review', 'fixer', 'qa', 'owner', 'conflict'];
export const ROUND_CAP = 3;
export const REVERT_ROUND = 'revert';

const OWNER_ACTS = new Set(['answered', 'sent_back']);
/** The `by` of a conflict round whose card the step `test-take` brought back to Todo. */
export const BY_TEST_TAKE = 'test-take';
const BEGUN_AFTER = ['qa', 'owner', REVERT_ROUND];
const USES_A_QA_ROUND = ['begin', 'test_queue', 'test_take', 'qa', 'reopen', 'review', 'ready'];
const USES_ANOTHER_ROUND = [...USES_A_QA_ROUND, 'checks'];
const USAGE = `Name the task and the kind of the round: round <issue> <${ROUND_KINDS.join('|')}>.`;

const ofIssue = (events, issue) => events.filter((event) => String(event.issue) === String(issue));

export const roundsOf = (events, issue) => ofIssue(events, issue).filter((event) => event.event === 'round');

function ownerActedSinceLastRound(events, issue) {
  const own = ofIssue(events, issue);
  const last = own.findLastIndex((event) => event.event === 'round');
  return own.slice(last + 1).some((event) => OWNER_ACTS.has(event.event));
}

/** Whether the cap holds the next round of `issue`: it has had three or more and the owner has not acted since the last. */
export const capHolds = (events, issue) => roundsOf(events, issue).length >= ROUND_CAP && !ownerActedSinceLastRound(events, issue);

const waitsForBegin = ({ kind, by }) => BEGUN_AFTER.includes(kind) || (kind === 'conflict' && by === BY_TEST_TAKE);

/** Whether the last round of `issue` is still to be used. With `flow.launch` on its agents tell when a launch of the task is recorded, and an agent that handed its work back uses it in any case; else one worked in place is used when it is recorded, one that waits for a `begin` once an event after it shows the work on it began or ended. */
export function roundUnused(events, issue, root) {
  const own = ofIssue(events, issue);
  if (config().flow.launch) {
    const { waits } = lastPass(root, own);
    if (!waits || hasLaunch(own)) return waits;
  }
  const last = own.findLastIndex((event) => event.event === 'round');
  if (last === -1 || !waitsForBegin(own[last])) return false;
  const uses = own[last].kind === 'qa' ? USES_A_QA_ROUND : USES_ANOTHER_ROUND;
  return !own.slice(last + 1).some((event) => uses.includes(event.event));
}

/** The refusal of a round past the cap, or null when the cap does not hold. */
export function capRefusal(events, issue) {
  if (!capHolds(events, issue)) return null;
  const kinds = roundsOf(events, issue).map((event) => event.kind);
  return {
    ok: false,
    capped: true,
    issue: Number(issue),
    rounds: kinds.length,
    reason: `Task ${issue} has had ${kinds.length} rounds (${kinds.join(', ')}) and the owner has not acted since the last one. Start no new round: commit and push what is done, then ask the owner with what keeps coming back, offering to split the task (name the parts) or to go on with a named change of approach. Their answer or a send back allows the next round.`,
  };
}

/** Records a round of `kind` on `issue` unless the cap holds it; `by` names the step that records it, when that matters later. */
export function roundStep({ root }, [issue, kind], { by } = {}) {
  if (!/^[1-9]\d*$/.test(issue ?? '') || !ROUND_KINDS.includes(kind)) return { ok: false, reason: USAGE };
  const journal = currentJournal(root);
  if (!journal) return { ok: false, reason: 'There is no run journal: run start first.' };
  const capped = capRefusal(readEvents(eventsPathOf(journal)).events, issue);
  if (capped) return capped;
  const all = logRound(root, issue, kind, { journal, by });
  return { ok: true, issue: Number(issue), kind, rounds: all.length, left: Math.max(0, ROUND_CAP - all.length) };
}

/** Logs a round of `kind` on `issue` in the journal with its line in the task's summary, the cap aside: the kinds of its rounds so far, none without a journal. */
export function logRound(root, issue, kind, { journal = currentJournal(root), by } = {}) {
  if (!journal) return [];
  const all = [...roundsOf(readEvents(eventsPathOf(journal)).events, issue).map((event) => event.kind), kind];
  logEvent(root, 'round', { issue: Number(issue), kind, ...(by ? { by } : {}) }, journal);
  writeTaskLines(journal, issue, [`- rounds: ${all.length} (${all.join(', ')})`]);
  return all;
}
