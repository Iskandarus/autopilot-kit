// How the session before this one ended, read from the run's events, and what start does about the worktree folder and the leftovers ledger after it.

import { handoffMissing } from '../../run/handoff/missing.mjs';
import { readableEvents } from '../../run/handoff/handed.mjs';
import { currentSession } from '../../runtime/active.mjs';
import { cleanStep } from './step.mjs';

const isStart = (event) => event.event === 'session_start';

/** `none` with no earlier session, `handed` when the latest one before `current` ended with its handoff, `cut` otherwise. */
export function previousSession(journal, current = currentSession()) {
  const events = readableEvents(journal);
  const starts = events.flatMap((event, at) => (isStart(event) && !(current && event.session === current) ? [at] : []));
  if (starts.length === 0) return 'none';
  const at = starts.at(-1);
  const next = events.findIndex((event, index) => index > at && isStart(event));
  const own = events.slice(at + 1, next === -1 ? undefined : next);
  const later = next === -1 ? [] : events.slice(next);
  const handoff = (event) => event.event === 'handoff';
  const handed = own.some((event) => handoff(event) && event.rotatedLate !== true) || later.some((event) => handoff(event) && event.rotatedLate === true);
  const named = handoffMissing(journal, current).includes(events[at].session);
  return handed && !named ? 'handed' : 'cut';
}

const failure = (error) => ({ cleanFailed: error.message.slice(0, 300) });

export function sessionBefore(journal) {
  try {
    return { previous: previousSession(journal) };
  } catch (error) {
    return { failed: failure(error) };
  }
}

export function cleanAfterSession(context, before) {
  if (before.failed) return before.failed;
  const { previous } = before;
  if (previous === 'none') return {};
  let answer;
  try {
    answer = cleanStep(context, previous === 'handed' ? ['--yes'] : [], { removeLedger: false });
  } catch (error) {
    return failure(error);
  }
  if (!answer.ok) return { cleanFailed: answer.reason };
  const ledger = answer.ledger?.listed.length > 0 ? { ledgerPending: { listed: answer.ledger.listed.map(({ path }) => path), bytes: answer.ledger.bytes } } : {};
  if (previous === 'cut') return { ...(answer.listed.length > 0 ? { cleanPending: { listed: answer.listed, bytes: answer.bytes } } : {}), ...ledger };
  return { ...(answer.removed.length > 0 ? { cleaned: { removed: answer.removed, freedBytes: answer.freedBytes } } : {}), ...ledger };
}
