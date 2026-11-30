// What one session used: its tokens, its API-equivalent cost, its roles and models with their shares of the session and of the run, and the Lead's part of the cost.

import { limitUse } from '../limits.mjs';
import { groupOf, groupsBy } from '../metrics.mjs';
import { SHARE_SCALE, round } from '../sessions/rounding.mjs';
import { spanOf } from '../sessions/span.mjs';

const RATIO_DIGITS = 1e3;

function shared({ weight, ...group }, { sessionWeight, runWeight, limits }) {
  const part = sessionWeight === 0 ? null : weight / sessionWeight;
  const of = (limit) => (limit === null || part === null ? null : round(limit * part, SHARE_SCALE));
  return { ...group, share5h: of(limits['5h']), share7d: of(limits['7d']), runShare: runWeight === 0 ? null : round(weight / runWeight, RATIO_DIGITS) };
}

/** The figures of the session, or `{}` when its Lead transcript is missing: the agents' part alone is not the session's. */
export function sessionUsage(events, session, { leads, agents, prices }) {
  const own = leads.filter((transcript) => transcript.session === session);
  if (own.length === 0) return {};
  const lead = { role: 'lead', messages: own.flatMap((transcript) => transcript.messages) };
  const entries = [lead, ...agents.filter((agent) => agent.session === session)];
  const everyMessage = entries.flatMap((entry) => entry.messages);
  const total = groupOf(everyMessage, prices);
  const context = {
    sessionWeight: total.weight,
    runWeight: groupOf([...leads, ...agents].flatMap((entry) => entry.messages), prices).weight,
    limits: limitUse(spanOf(events, session) ?? []),
  };
  const byRole = groupsBy(entries, prices, (entry) => entry.role);
  const byModel = groupsBy(everyMessage.map((message) => ({ messages: [message] })), prices, (entry) => entry.messages[0].model);
  const figures = (groups) => Object.fromEntries([...groups].map(([key, group]) => [key, shared(group, context)]));
  const leadWeight = byRole.get('lead').weight;
  return {
    tokens: total.tokens,
    cost: total.cost,
    roles: figures(byRole),
    models: figures(byModel),
    leadShare: total.cost === null || total.weight === 0 ? null : round(leadWeight / total.weight, RATIO_DIGITS),
  };
}
