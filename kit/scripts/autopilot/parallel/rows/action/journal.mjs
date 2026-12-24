// The run journal as the actions read it: the agents of a task at work, the lines of State the kit cannot place, and the events with the count of the lines that cannot be read.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { agentOf } from '../../../run/in-flight/tasks.mjs';
import { currentJournal, eventsPathOf } from '../../../run/journal.mjs';
import { HEADINGS, STATE_HEADINGS } from '../../../run/sections.mjs';

const SECTION = /^## (.*?)\s*$/;
const TASK = /^### (\d+)\b/;
const HEADING = /^\s*#{2,6}/;
const AGENT_LIKE = /^[^\p{L}\p{N}]*agents?\b/iu;
const ENDED = /\|\s*ended\b/;
const DATE_OR_TIME = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}/g;

const numbersIn = (line) => (line.replace(DATE_OR_TIME, '').match(/\d+/g) ?? []).map(Number);

const isKnownSection = (name) => [...HEADINGS, ...STATE_HEADINGS].includes(name);

/** The lines of State, those before the first section too, up to the next section the kit writes. */
function stateLines(text) {
  let inState = true;
  return text.split(/\r?\n/).filter((line) => {
    const name = SECTION.exec(line)?.[1];
    if (!isKnownSection(name)) return inState;
    inState = STATE_HEADINGS.includes(name);
    return false;
  });
}

/** The agent lines of State not ended as `agents`, each `{issue, id, role}`, and as `odd`, each `{issues, line}`, the lines on an agent or a task in another form than the kit writes. */
export function readState(text) {
  const agents = [];
  const odd = [];
  let issue = null;
  for (const line of stateLines(text)) {
    const task = TASK.exec(line);
    if (task) issue = Number(task[1]);
    else if (HEADING.test(line)) odd.push({ issues: numbersIn(line), line: line.trim() });
    else if (issue !== null && AGENT_LIKE.test(line) && !ENDED.test(line)) {
      const agent = agentOf(line);
      if (agent) agents.push({ issue, id: agent.id, role: agent.role });
      else odd.push({ issues: [issue], line: line.trim() });
    }
  }
  return { agents, odd };
}

/** The journal of the run as `{agents, odd, events, skippedLines, eventsFile}`, empty when no run is open; throws when it cannot be read. */
export function readJournal(root) {
  const path = currentJournal(root);
  if (!path) return { agents: [], odd: [], events: [], skippedLines: 0, eventsFile: null };
  const eventsPath = eventsPathOf(path);
  return { ...readState(readFileSync(path, 'utf8')), ...readEvents(eventsPath), eventsFile: basename(eventsPath) };
}
