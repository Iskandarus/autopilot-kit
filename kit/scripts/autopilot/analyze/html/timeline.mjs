// The sessions of a run, latest first, each with its agents; the agents that belong to no session close the list.

import { dateOf } from './format.mjs';

const ID_LENGTH = 8;
const TIME_START = 11;
const TIME_END = 16;

const startOf = (row) => (row.startedAt ? Date.parse(row.startedAt) : 0);

function agentOf(agent) {
  return {
    id: agent.id,
    short: agent.id.slice(0, ID_LENGTH),
    role: agent.role,
    model: agent.model ?? null,
    tokens: agent.tokens ?? 0,
    runShare: agent.runShare ?? null,
    cost: agent.cost ?? null,
    requests: agent.requests,
    peak: agent.peak,
    last: agent.last,
    task: agent.task,
  };
}

function sessionOf(row, agents) {
  return {
    id: row.id,
    short: row.id.slice(0, ID_LENGTH),
    date: row.startedAt ? dateOf(row.startedAt) : null,
    time: row.startedAt ? row.startedAt.slice(TIME_START, TIME_END) : null,
    durationMin: row.durationMin ?? null,
    end: row.endReason ?? null,
    used5h: row.used5h ?? null,
    used7d: row.used7d ?? null,
    runShare: row.runShare ?? null,
    leadModel: row.leadModel ?? null,
    handed: row.handed,
    handedTasks: row.handedTasks ?? [],
    agents: agents.filter((agent) => agent.session === row.id).map(agentOf),
  };
}

export function timelineOf(metrics) {
  const agents = metrics.agentContexts ?? [];
  const rows = [...(metrics.sessions ?? [])].sort((a, b) => startOf(b) - startOf(a));
  const known = new Set(rows.map((row) => row.id));
  const loose = agents.filter((agent) => !known.has(agent.session)).map(agentOf);
  const sessions = rows.map((row) => sessionOf(row, agents));
  return loose.length > 0 ? [...sessions, { id: null, short: null, agents: loose }] : sessions;
}
