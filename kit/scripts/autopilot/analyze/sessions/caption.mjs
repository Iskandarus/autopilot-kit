// The lines that open the caption of a report sent for one session: how it ended, what it handed over and merged, and the plan limits it used.

import { text } from '../../service/texts.mjs';
import { limitUse, weekOnly } from '../limits.mjs';

const ID_LENGTH = 8;
const IDLE_REASONS = { batch: 'captionSessionIdleBatch', nothing_left: 'captionSessionIdleNothingLeft', stopped: 'captionSessionIdleStopped' };
const REASONS = { batch: 'captionReasonBatch', nothing_left: 'captionReasonNothingLeft', stopped: 'captionReasonStopped' };

const timeOf = (event) => Date.parse(event.ts);
const rise = (value) => (value === null ? text('captionUnknownValue') : `+${value}%`);

export function spanOf(events, session) {
  const starts = events
    .filter((event) => event.event === 'session_start' && typeof event.session === 'string' && !Number.isNaN(timeOf(event)))
    .sort((a, b) => timeOf(a) - timeOf(b));
  const own = starts.find((event) => event.session === session);
  if (own === undefined) return undefined;
  const next = starts.find((event) => timeOf(event) > timeOf(own) && event.session !== session);
  return events.filter((event) => !Number.isNaN(timeOf(event)) && timeOf(event) >= timeOf(own) && (next === undefined || timeOf(event) < timeOf(next)));
}

export const reasonText = (reason) => (REASONS[reason] ? text(REASONS[reason]) : text('captionReasonOther', { reason }));

export function sessionLines(events, session) {
  const id = String(session).slice(0, ID_LENGTH);
  const span = spanOf(events, session);
  const handoff = span?.findLast((event) => event.event === 'handoff');
  if (handoff === undefined) return [text('captionSessionEndUnknown', { session: id })];
  const handed = Number.isFinite(handoff.handedOver) ? handoff.handedOver : 0;
  const reason = String(handoff.reason ?? '');
  if (handed === 0 && !span.some((event) => event.event === 'begin')) {
    return [text(IDLE_REASONS[reason] ?? 'captionSessionIdleOther', { session: id, reason })];
  }
  const merged = new Set(span.filter((event) => event.event === 'merged').map((event) => event.issue)).size;
  const used = limitUse(span);
  const figures = { session: id, reason: reasonText(reason), handed, merged, week: rise(used['7d']) };
  return [weekOnly(used['5h'], used['7d']) ? text('captionSessionWeek', figures) : text('captionSession', { ...figures, five: rise(used['5h']) })];
}
