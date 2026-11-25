// The figures of every session's subagents, kept beside the journal so a session whose transcripts were cleared still counts in each later report.

import { readFileSync, writeFileSync } from 'node:fs';

export const keptPathOf = (stem) => `${stem}.subagents.json`;

export function readKept(stem) {
  try {
    const kept = JSON.parse(readFileSync(keptPathOf(stem), 'utf8'));
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return {};
    return Object.fromEntries(Object.entries(kept).map(([session, agents]) => [session, (Array.isArray(agents) ? agents : []).map((agent) => ({ ...agent, folders: agent.folders ?? {} }))]));
  } catch {
    return {};
  }
}

export function withLive(kept, session, live) {
  const byId = new Map((kept[session] ?? []).map((agent) => [agent.id, agent]));
  for (const agent of live) byId.set(agent.id, agent);
  return [...byId.values()];
}

export function keep(stem, kept) {
  writeFileSync(keptPathOf(stem), JSON.stringify(kept));
}
