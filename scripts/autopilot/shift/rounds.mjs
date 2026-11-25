// The rounds of a task, each pass back to an agent after its first author hand-back: logged with its kind, and held at three until the owner acts.

import { readEvents } from '../analyze/read/journal.mjs';
import { logEvent } from '../run/events.mjs';
import { currentJournal, eventsPathOf, writeTaskLines } from '../run/journal.mjs';

export const ROUND_KINDS = ['review', 'fixer', 'qa', 'owner', 'conflict'];
export const ROUND_CAP = 3;

const OWNER_ACTS = new Set(['answered', 'sent_back']);
const USAGE = `Name the task and the kind of the round: round <issue> <${ROUND_KINDS.join('|')}>.`;

const ofIssue = (events, issue) => events.filter((event) => String(event.issue) === String(issue));

export const roundsOf = (events, issue) => ofIssue(events, issue).filter((event) => event.event === 'round');

function ownerActedSinceLastRound(events, issue) {
  const own = ofIssue(events, issue);
  const last = own.findLastIndex((event) => event.event === 'round');
  return own.slice(last + 1).some((event) => OWNER_ACTS.has(event.event));
}

export function roundStep({ root }, [issue, kind]) {
  if (!/^[1-9]\d*$/.test(issue ?? '') || !ROUND_KINDS.includes(kind)) return { ok: false, reason: USAGE };
  const journal = currentJournal(root);
  if (!journal) return { ok: false, reason: 'There is no run journal: run start first.' };
  const { events } = readEvents(eventsPathOf(journal));
  const kinds = roundsOf(events, issue).map((event) => event.kind);
  if (kinds.length >= ROUND_CAP && !ownerActedSinceLastRound(events, issue)) {
    return {
      ok: false,
      capped: true,
      issue: Number(issue),
      rounds: kinds.length,
      reason: `Task ${issue} has had ${kinds.length} rounds (${kinds.join(', ')}) and the owner has not acted since the last one. Start no new round: commit and push what is done, then ask the owner with what keeps coming back, offering to split the task (name the parts) or to go on with a named change of approach. Their answer or a send back allows the next round.`,
    };
  }
  const all = [...kinds, kind];
  logEvent(root, 'round', { issue: Number(issue), kind }, journal);
  writeTaskLines(journal, issue, [`- rounds: ${all.length} (${all.join(', ')})`]);
  return { ok: true, issue: Number(issue), kind, rounds: all.length, left: Math.max(0, ROUND_CAP - all.length) };
}
