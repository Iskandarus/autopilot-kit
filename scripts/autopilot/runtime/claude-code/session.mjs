// What Claude Code keeps of a session: when a subagent of it last wrote its transcript, and the files that may be removed once it is over.

import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PLAIN_ID, projectsFolder, tempFolder } from './folders.mjs';

export function lastActivity(mainFolder, sessions, agent) {
  const projects = projectsFolder(mainFolder);
  if (projects && PLAIN_ID.test(agent)) {
    for (const session of sessions) {
      const file = join(projects, session, 'subagents', `agent-${agent}.jsonl`);
      if (existsSync(file)) return { known: true, at: statSync(file).mtimeMs };
    }
  }
  return { known: true, at: null };
}

export function sessionFiles(mainFolder, session, { home, temp } = {}) {
  const projects = projectsFolder(mainFolder, home);
  const tasks = tempFolder(mainFolder, temp);
  return [
    projects && { base: dirname(projects), target: join(projects, session, 'subagents') },
    projects && { base: dirname(projects), target: join(projects, session, 'tool-results') },
    tasks && { base: dirname(tasks), target: join(tasks, session, 'tasks') },
  ].filter(Boolean);
}
