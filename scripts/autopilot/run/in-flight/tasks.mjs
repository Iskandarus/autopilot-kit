// Reads from a run journal the tasks in flight with their worktrees and agents, and the sessions of its events.

import { readEvents } from '../../analyze/read/journal.mjs';
import { currentSession } from '../../runtime/active.mjs';
import { eventsPathOf } from '../journal.mjs';
import { STATE_HEADINGS } from '../sections.mjs';

/** The agent an `- agent:` line of a task names, as `{id, role, ended}`, or null for another line. */
export function agentOf(line) {
  const agent = line.match(/^- agent:\s*([^|\s]+)\s*(?:\|\s*([^|]*?)\s*(?:\||$))?/);
  return agent && { id: agent[1], role: agent[2] || 'unknown', ended: /\|\s*ended\s*$/.test(line) };
}

export function tasksInFlight(text) {
  const tasks = [];
  let task = null;
  let inState = true;
  for (const line of text.split(/\r?\n/)) {
    const section = line.match(/^## (.*?)\s*$/);
    if (section) inState = STATE_HEADINGS.includes(section[1]);
    const heading = inState ? line.match(/^### (\d+)\b\s*(.*)$/) : null;
    if (heading) {
      task = { issue: Number(heading[1]), title: heading[2].trim(), worktree: null, agents: [] };
      tasks.push(task);
      continue;
    }
    if (/^## /.test(line)) task = null;
    if (!task) continue;
    const worktree = line.match(/^- worktree:\s*(.+?)\s*$/);
    const agent = agentOf(line);
    if (worktree) task.worktree = worktree[1].replace(/^`|`$/g, '');
    if (agent) task.agents.push(agent);
  }
  return tasks;
}

export function sessionsOf(journal, current = currentSession()) {
  const { events } = readEvents(eventsPathOf(journal));
  const started = events.filter((event) => event.event === 'session_start' && event.session).map((event) => event.session);
  return [...new Set([...started, ...(current ? [current] : [])])];
}
