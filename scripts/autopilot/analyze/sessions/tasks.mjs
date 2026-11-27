// The tasks a session worked on and what each used in that session, for the caption of a report sent for one session.

import { limitUse } from '../limits.mjs';
import { UNASSIGNED } from '../attribute/attribute.mjs';
import { costOf } from '../prices.mjs';
import { SHARE_SCALE, round } from './rounding.mjs';
import { spanOf } from './caption.mjs';

const RATIO_DIGITS = 1e3;
const WORK_EVENTS = new Set(['begin', 'round', 'ready', 'ask']);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const weightOf = (messages, prices) => sum(messages.map((message) => costOf(prices, message) ?? 0));

/** The tasks with work in the session, largest first, each with its shares of that session; empty when the session is unknown. */
export function sessionTasks(events, session, { leads, agents, prices }) {
  const span = spanOf(events, session);
  if (span === undefined) return [];
  const own = agents.filter((agent) => agent.session === session);
  const keys = new Set([
    ...span.filter((event) => WORK_EVENTS.has(event.event) && event.issue !== undefined).map((event) => String(event.issue)),
    ...own.map((agent) => agent.task),
  ]);
  keys.delete(UNASSIGNED);
  const limits = limitUse(span);
  const lead = leads.filter((transcript) => transcript.session === session).flatMap((transcript) => transcript.messages);
  const sessionWeight = weightOf([...lead, ...own.flatMap((agent) => agent.messages)], prices);
  const runWeight = weightOf([...leads, ...agents].flatMap((entry) => entry.messages), prices);
  const shareOf = (rise, weight) => (rise === null || sessionWeight === 0 ? null : round(rise * weight / sessionWeight, SHARE_SCALE));
  return [...keys]
    .map((key) => {
      const weight = weightOf(own.filter((agent) => agent.task === key).flatMap((agent) => agent.messages), prices);
      return [key, { weight, share5h: shareOf(limits['5h'], weight), share7d: shareOf(limits['7d'], weight), runShare: runWeight === 0 ? null : round(weight / runWeight, RATIO_DIGITS) }];
    })
    .sort(([, a], [, b]) => b.weight - a.weight);
}
