// The agents of the open journal, not marked ended, whose transcript has not changed for longer than the limit, for the Lead to stop at the end of a batch.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { currentJournal } from '../run/journal.mjs';
import { PLAIN_ID, mainFolderOf, projectsFolder } from '../analyze/read/folders.mjs';
import { sessionsOf, tasksInFlight } from './journal.mjs';

export const DEFAULT_STALL_MINUTES = 30;
export const NO_TRANSCRIPT = 'no transcript';

function lastChange(projects, sessions, agent) {
  if (!projects || !PLAIN_ID.test(agent)) return null;
  for (const session of sessions) {
    const file = join(projects, session, 'subagents', `agent-${agent}.jsonl`);
    if (existsSync(file)) return statSync(file).mtimeMs;
  }
  return null;
}

function limitOf(text) {
  const value = Number(text ?? process.env.AUTOPILOT_STALL_MINUTES ?? DEFAULT_STALL_MINUTES);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function stalledStep(context, [minutes]) {
  const limit = limitOf(minutes);
  if (limit === null) return { ok: false, reason: 'The limit is a number of minutes: stalled [minutes].' };
  const journal = currentJournal(context.root);
  if (!journal) return { ok: false, reason: 'There is no open run journal: run start first.' };
  const now = (context.now ?? Date.now)();
  const projects = projectsFolder(mainFolderOf(context.root));
  const sessions = sessionsOf(journal);
  const stalled = [];
  for (const task of tasksInFlight(readFileSync(journal, 'utf8'))) {
    for (const agent of task.agents.filter(({ ended }) => !ended)) {
      const changed = lastChange(projects, sessions, agent.id);
      const entry = { agent: agent.id, task: `${task.issue} ${task.title}`.trim(), role: agent.role };
      if (changed === null) stalled.push({ ...entry, lastLine: NO_TRANSCRIPT });
      else if (now - changed > limit * 60 * 1000) stalled.push({ ...entry, lastLine: new Date(changed).toISOString() });
    }
  }
  return { ok: true, minutes: limit, stalled };
}
