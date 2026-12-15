// Reads a run journal (tasks, branches, agents) and its events file.

import { existsSync, readFileSync } from 'node:fs';

export function parseJournal(text) {
  const tasks = [];
  const seen = new Map();
  let task = null;
  for (const line of text.split('\n')) {
    const heading = line.match(/^### (\d+)\b\s*(.*)$/);
    if (heading) {
      const issue = Number(heading[1]);
      task = seen.get(issue) ?? { issue, title: heading[2].trim(), branch: '', agents: [] };
      if (!seen.has(issue)) tasks.push(task);
      seen.set(issue, task);
    } else if (/^## /.test(line)) {
      task = null;
    } else if (task) {
      const branch = line.match(/^- branch:\s*(\S+)/);
      const agent = line.match(/^- agent:\s*([^|\s]+)/);
      if (branch) task.branch = branch[1];
      if (agent) task.agents.push(agent[1]);
    }
  }
  return { finished: /^Status: finished/.test(text), tasks };
}

/** False for an ask event of a question that belongs to no task. */
export const belongsToTask = (event) => !(event.event === 'ask' && event.noTask === true);

export function readEvents(path) {
  if (!existsSync(path)) return { events: [], skippedLines: 0 };
  const events = [];
  let skippedLines = 0;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      skippedLines += 1;
    }
  }
  return { events, skippedLines };
}
