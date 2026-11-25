// What each subagent used and the context it gathered: per request, the input plus the cache reads and writes it sent; and the Lead's context per session.

import { costOf } from '../prices.mjs';
import { round } from './rounding.mjs';

const COST_DIGITS = 1e6;
const RATIO_DIGITS = 1e3;
const sum = (values) => values.reduce((total, value) => total + value, 0);

const known = (messages) => messages.map((message) => message.context).filter(Number.isFinite);
const peakOf = (contexts) => (contexts.length === 0 ? null : Math.max(...contexts));
const lastOf = (messages) => {
  const context = messages.at(-1)?.context;
  return Number.isFinite(context) ? context : null;
};

export function leadContext(lead) {
  const contexts = known((lead?.messages ?? []).filter((message) => !message.sidechain));
  if (contexts.length === 0) return null;
  const total = contexts.reduce((sum, context) => sum + context, 0);
  return { start: contexts[0], peak: peakOf(contexts), end: contexts.at(-1), average: Math.round(total / contexts.length) };
}

export function modelOf(messages) {
  const counts = new Map();
  for (const { model } of messages) counts.set(model, (counts.get(model) ?? 0) + 1);
  const ranked = [...counts].sort(([modelA, a], [modelB, b]) => b - a || (modelA < modelB ? -1 : 1));
  return ranked[0]?.[0] ?? null;
}

function usageOf(messages, prices, totalWeight) {
  const costs = messages.map((message) => costOf(prices, message));
  const weight = sum(costs.filter((cost) => cost !== null));
  return {
    model: modelOf(messages),
    tokens: sum(messages.map((message) => message.input + message.output + message.cacheWrite5m + message.cacheWrite1h + message.cacheRead)),
    cost: costs.includes(null) ? null : round(sum(costs), COST_DIGITS),
    runShare: totalWeight === 0 ? null : round(weight / totalWeight, RATIO_DIGITS),
  };
}

export function agentContexts(agents, { prices = {}, totalWeight = 0 } = {}) {
  return agents
    .map((agent) => ({ id: agent.id, session: agent.session ?? null, task: agent.task, role: agent.role, ...usageOf(agent.messages, prices, totalWeight), requests: agent.messages.length, peak: peakOf(known(agent.messages)), last: lastOf(agent.messages) }))
    .sort((a, b) => (b.peak ?? -1) - (a.peak ?? -1) || String(a.session).localeCompare(String(b.session)) || a.id.localeCompare(b.id));
}
