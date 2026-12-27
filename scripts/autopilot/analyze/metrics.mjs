// Joins the journal, the events and the transcripts into the metrics of a run, or gives those of the events alone when the usage is unknown: tokens, API-equivalent cost and limit shares per task, role and model, the Lead's wake-ups and requests spent only on the journal, the questions to the owner, the general-purpose agents and the context of every agent.

import { limitSamples, limitUse } from './limits.mjs';
import { computeSessions } from './sessions/sessions.mjs';
import { agentContexts } from './sessions/context.mjs';
import { costOf } from './prices.mjs';
import { SHARE_SCALE, round } from './sessions/rounding.mjs';
import { METHODS, UNASSIGNED, attribute, describe, summary } from './attribute/attribute.mjs';
import { roundsOf } from '../shift/rounds.mjs';
import { outcomeOf } from './tasks/outcome.mjs';

const GENERAL_PURPOSE = 'general-purpose';
const COST_DIGITS = 1e6;
const RATIO_DIGITS = 1e3;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const USAGE_COLUMNS = ['runShare', 'leadModel', 'leadShare5h', 'leadShare7d', 'journalRequests', 'leadContext'];
const distinctIssues = (events, name) => new Set(events.filter((event) => event.event === name).map((event) => String(event.issue)));
const asksOf = (events) => events.filter((event) => event.event === 'ask');
const repeatedOf = (asks) => asks.filter((event) => (event.decisions ?? []).length > 0)
  .map((event) => ({ task: String(event.issue), question: event.question ?? '', decisions: event.decisions }));

export function tokensOf(messages) {
  const tokens = {
    input: sum(messages.map((message) => message.input)),
    output: sum(messages.map((message) => message.output)),
    cacheWrite: sum(messages.map((message) => message.cacheWrite5m + message.cacheWrite1h)),
    cacheRead: sum(messages.map((message) => message.cacheRead)),
  };
  return { ...tokens, total: tokens.input + tokens.output + tokens.cacheWrite + tokens.cacheRead };
}

export function groupOf(messages, prices) {
  const costs = messages.map((message) => costOf(prices, message));
  return {
    tokens: tokensOf(messages),
    cost: costs.includes(null) ? null : round(sum(costs), COST_DIGITS),
    weight: sum(costs.filter((cost) => cost !== null)),
  };
}

export function groupsBy(entries, prices, keyOf) {
  const buckets = new Map();
  for (const entry of entries) {
    const key = keyOf(entry);
    buckets.set(key, [...(buckets.get(key) ?? []), ...entry.messages]);
  }
  return new Map([...buckets].map(([key, messages]) => [key, groupOf(messages, prices)]));
}

function withShares({ weight, ...group }, total, limits) {
  const part = total === 0 ? null : weight / total;
  const of = (limit) => (limit === null || part === null ? null : round(limit * part, SHARE_SCALE));
  return { ...group, share5h: of(limits['5h']), share7d: of(limits['7d']), runShare: part === null ? null : round(part, RATIO_DIGITS) };
}

const cacheHits = (messages) => {
  const read = sum(messages.map((message) => message.cacheRead));
  const all = sum(messages.map((message) => message.input + message.cacheWrite5m + message.cacheWrite1h + message.cacheRead));
  return all === 0 ? null : round(read / all, RATIO_DIGITS);
};

function wakeUpsOf(leads, assigned) {
  const taskOf = new Map(assigned.map((agent) => [agent.id, agent.task]));
  const byTask = new Map();
  let other = 0;
  for (const id of leads.flatMap((transcript) => transcript.wakers ?? [])) {
    const task = taskOf.get(id);
    if (task === undefined) other += 1;
    else byTask.set(task, (byTask.get(task) ?? 0) + 1);
  }
  return { byTask, other };
}

/** The metrics the events give by themselves, for a run whose usage the runtime does not know: no token, cost or share. */
export function computeEventMetrics({ run, events, skippedLines = 0 }) {
  const issues = new Set(events.filter((event) => event.issue !== undefined).map((event) => String(event.issue)));
  const rounds = Object.fromEntries([...issues].map((key) => [key, { rounds: roundsOf(events, key).length }]));
  const sessions = computeSessions({ events, leads: [], subagents: [], tasks: rounds, prices: {} })
    .map((row) => Object.fromEntries(Object.entries(row).filter(([name]) => !USAGE_COLUMNS.includes(name))));
  const limits = limitUse(events);
  const asks = asksOf(events);
  return {
    usageUnknown: true,
    run,
    handed: distinctIssues(events, 'ready').size,
    merged: distinctIssues(events, 'merged').size,
    limit5h: limits['5h'],
    limit7d: limits['7d'],
    limitSamples: limitSamples(events),
    questions: asks.length,
    repeatedQuestions: repeatedOf(asks),
    sessions,
    skippedLines,
  };
}

export function computeMetrics({ run, tasks, events, sources, leads, subagents, prices, skippedLines = 0 }) {
  const lead = { role: 'lead', messages: leads.flatMap((transcript) => transcript.messages) };
  const assigned = attribute(subagents, { tasks, events, sources });
  const everyMessage = [lead, ...assigned].flatMap((entry) => entry.messages);
  const issues = new Set([...tasks.map((task) => String(task.issue)), ...events.filter((event) => event.issue !== undefined).map((event) => String(event.issue))]);
  const taskKeys = [...new Set([...issues, ...assigned.map((agent) => agent.task)])];
  const limits = limitUse(events);
  const wakeUps = wakeUpsOf(leads, assigned);
  const total = groupOf(everyMessage, prices);
  const share = (group) => withShares(group, total.weight, limits);
  const byTask = groupsBy(assigned, prices, (agent) => agent.task);
  const byRole = groupsBy([lead, ...assigned], prices, (entry) => entry.role);
  const byModel = groupsBy(everyMessage.map((message) => ({ messages: [message] })), prices, (entry) => entry.messages[0].model);
  const leadGroup = byRole.get('lead');
  const entries = (map) => Object.fromEntries([...map].map(([key, group]) => [key, share(group)]));
  const asks = asksOf(events);
  const taskMetrics = Object.fromEntries(taskKeys.map((key) => {
    const own = assigned.filter((agent) => agent.task === key);
    const group = byTask.get(key) ?? groupOf([], prices);
    const questions = asks.filter((event) => String(event.issue) === key).length;
    return [key, { ...share(group), rounds: roundsOf(events, key).length, questions, agents: own.length, wakeUps: wakeUps.byTask.get(key) ?? 0, ...outcomeOf(events, key, own.length) }];
  }));
  const repeatedQuestions = repeatedOf(asks);
  const generalAgents = assigned.filter((agent) => agent.role === GENERAL_PURPOSE)
    .map((agent) => ({ agent, group: groupOf(agent.messages, prices) }))
    .sort((a, b) => b.group.weight - a.group.weight)
    .map(({ agent, group }) => {
      const { share5h, share7d, runShare } = share(group);
      return { id: agent.id, task: agent.task, description: summary(agent), share5h, share7d, runShare };
    });

  return {
    run,
    handed: distinctIssues(events, 'ready').size,
    merged: distinctIssues(events, 'merged').size,
    limit5h: limits['5h'],
    limit7d: limits['7d'],
    limitSamples: limitSamples(events),
    tokens: total.tokens,
    totalCost: round(total.weight, COST_DIGITS),
    leadCost: round(leadGroup.weight, COST_DIGITS),
    leadShare: total.weight === 0 ? null : round(leadGroup.weight / total.weight, RATIO_DIGITS),
    journalRequests: { only: sum(leads.map((transcript) => transcript.bookkeeping ?? 0)), of: lead.messages.length },
    tasks: taskMetrics,
    questions: asks.length,
    repeatedQuestions,
    wakeUps: { agents: sum([...wakeUps.byTask.values()]), other: wakeUps.other },
    attribution: Object.fromEntries([...METHODS, UNASSIGNED].map((method) => [method, assigned.filter((agent) => agent.method === method).length])),
    unassignedAgents: assigned.filter((agent) => agent.method === UNASSIGNED).map(describe),
    generalAgents,
    sessions: computeSessions({ events, leads, subagents, tasks: taskMetrics, prices }),
    agentContexts: agentContexts(assigned, { prices, totalWeight: total.weight }),
    roles: entries(byRole),
    models: entries(byModel),
    interruptions: sum([...leads, ...subagents].map((transcript) => transcript.interruptions)),
    cacheHits: { lead: cacheHits(lead.messages), all: cacheHits(everyMessage) },
    unpriced: [...new Set(everyMessage.filter((message) => costOf(prices, message) === null).map((message) => message.model))].sort(),
    skippedLines,
  };
}
