// The agents of the open journal, not marked ended, that have done nothing for longer than the limit, for the Lead to stop at the end of a batch; those the runtime cannot tell of are named apart.

import { readFileSync } from 'node:fs';
import { currentJournal } from '../journal.mjs';
import { mainFolderOf } from '../../analyze/read/folders.mjs';
import { runtime } from '../../runtime/active.mjs';
import { sessionsOf, tasksInFlight } from './tasks.mjs';

export const DEFAULT_STALL_MINUTES = 30;
export const NO_TRANSCRIPT = 'no transcript';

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
  const main = mainFolderOf(context.root);
  const sessions = sessionsOf(journal);
  const stalled = [];
  const unknown = [];
  for (const task of tasksInFlight(readFileSync(journal, 'utf8'))) {
    for (const agent of task.agents.filter(({ ended }) => !ended)) {
      const activity = runtime().lastActivity(main, sessions, agent.id);
      const entry = { agent: agent.id, task: `${task.issue} ${task.title}`.trim(), role: agent.role };
      if (!activity.known) unknown.push(entry);
      else if (activity.at === null) stalled.push({ ...entry, lastLine: NO_TRANSCRIPT });
      else if (now - activity.at > limit * 60 * 1000) stalled.push({ ...entry, lastLine: new Date(activity.at).toISOString() });
    }
  }
  return { ok: true, minutes: limit, stalled, ...(unknown.length > 0 ? { unknown } : {}) };
}
