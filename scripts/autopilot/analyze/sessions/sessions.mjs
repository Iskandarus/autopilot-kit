// The metrics of each session of a run: its Lead model and context, what it handed over, the Lead's estimated limit use per task handed, its requests spent only on the journal, the rounds, and what the owner and QA sent back.

import { limitUse } from '../limits.mjs';
import { costOf } from '../prices.mjs';
import { leadContext, modelOf } from './context.mjs';
import { SHARE_SCALE, round } from './rounding.mjs';

const ROUND_DIGITS = 100;
const RATIO_DIGITS = 1e3;
const MS_PER_MINUTE = 60000;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const numberOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const timeOf = (event) => Date.parse(event.ts);

/** QA's come-backs: the bugs a Lead's own qa event counts, and one per issue and head that a tester's test-done failed. */
function qaCameBack(qaEvents) {
  const failedHeads = new Set(qaEvents.filter((event) => event.group && event.result === 'fail').map((event) => `${event.issue}@${event.head}`));
  return sum(qaEvents.filter((event) => !event.group).map((event) => numberOf(event.bugs))) + failedHeads.size;
}

function startsOf(events) {
  return events
    .filter((event) => event.event === 'session_start' && typeof event.session === 'string' && event.session !== '' && !Number.isNaN(timeOf(event)))
    .map((event) => ({ at: timeOf(event), id: event.session }))
    .sort((a, b) => a.at - b.at);
}

function eventsBySession(events, ids, starts) {
  const known = new Set(ids);
  const groups = new Map(ids.map((id) => [id, []]));
  for (const event of events) {
    const named = event.event === 'ready' && known.has(event.session) ? event.session : undefined;
    const own = named ?? (Number.isNaN(timeOf(event)) ? undefined : starts.findLast((start) => start.at <= timeOf(event))?.id);
    if (own !== undefined) groups.get(own).push(event);
  }
  return groups;
}

function leadShareOf(lead, subagents, prices) {
  if (lead === undefined) return null;
  const costs = lead.messages.map((message) => costOf(prices, message));
  if (costs.includes(null)) return null;
  const others = sum(subagents.flatMap((agent) => agent.messages.map((message) => costOf(prices, message) ?? 0)));
  const own = sum(costs);
  return own + others === 0 ? null : own / (own + others);
}

function perTask(rise, share, handed) {
  return rise === null || share === null || handed === 0 ? null : round(rise * share / handed, SHARE_SCALE);
}

const weightOf = (messages, prices) => sum(messages.map((message) => costOf(prices, message) ?? 0));

function spanOf(id, events) {
  const started = events.find((event) => event.event === 'session_start' && event.session === id);
  const handoff = events.findLast((event) => event.event === 'handoff');
  const minutes = started && handoff && !Number.isNaN(timeOf(handoff)) ? Math.round((timeOf(handoff) - timeOf(started)) / MS_PER_MINUTE) : null;
  return { startedAt: started?.ts ?? null, durationMin: minutes, endReason: handoff ? String(handoff.reason ?? '') : null };
}

function runShareOf(id, { leads, subagents, prices, totalWeight }) {
  const own = [...leads.filter((transcript) => transcript.session === id), ...subagents.filter((agent) => agent.session === id)];
  return totalWeight === 0 ? null : round(weightOf(own.flatMap((entry) => entry.messages), prices) / totalWeight, RATIO_DIGITS);
}

function rowOf(id, events, { leads, subagents, taskRounds, prices, totalWeight }) {
  const lead = leads.find((transcript) => transcript.session === id);
  const issues = new Set(events.filter((event) => event.event === 'ready').map((event) => String(event.issue)));
  const handed = issues.size;
  const limits = limitUse(events);
  const share = leadShareOf(lead, subagents.filter((agent) => agent.session === id), prices);
  const named = (name) => events.filter((event) => event.event === name);
  return {
    id,
    ...spanOf(id, events),
    used5h: limits['5h'],
    used7d: limits['7d'],
    runShare: runShareOf(id, { leads, subagents, prices, totalWeight }),
    leadModel: lead ? modelOf(lead.messages) : null,
    handed,
    handedTasks: [...issues],
    leadShare5h: perTask(limits['5h'], share, handed),
    leadShare7d: perTask(limits['7d'], share, handed),
    journalRequests: lead ? { only: lead.bookkeeping ?? 0, of: lead.messages.length } : null,
    rounds: handed === 0 ? null : round(sum([...issues].map((issue) => taskRounds[issue] ?? 0)) / handed, ROUND_DIGITS),
    rejected: sum(named('triage').map((event) => numberOf(event.rejected))),
    cameBack: qaCameBack(named('qa')) + named('sent_back').length,
    leadContext: leadContext(lead),
  };
}

export function computeSessions({ events, leads, subagents, tasks, prices }) {
  const starts = startsOf(events);
  const ids = [...new Set(starts.map((start) => start.id))];
  const groups = eventsBySession(events, ids, starts);
  const taskRounds = Object.fromEntries(Object.entries(tasks).map(([key, task]) => [key, task.rounds]));
  const totalWeight = weightOf([...leads, ...subagents].flatMap((entry) => entry.messages), prices);
  return ids.map((id) => rowOf(id, groups.get(id), { leads, subagents, taskRounds, prices, totalWeight }));
}
