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
const SEVERAL_TASKS = /^### \d+(?:[\s,;&+/#(]*(?:[,;&+/]|\b(?:and|or|with)\b)[\s#]*\d+)+|^### \d+(?:[^\p{L}\d]+\d+)+[^\p{L}\d]*$/iu;
const AGENT_LIKE = /^[^\p{L}]*agents?\b/iu;
const ENDED = /^[^\p{L}]*agent\b.*\|\s*ended\b[^|]*$/iu;
const TWO_AGENTS = /\bagents?\b.*\bagents?\s*:.*\|\s*ended\b|[;,]\s*(?=[^\s|;,]*\p{L})[^\s|;,]+\s*\|(?:.*\|)?\s*ended\b/iu;
const DATE_OR_TIME = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}/g;

/** Whether the line tells of the end of one agent alone. */
const isEnded = (line) => ENDED.test(line) && !TWO_AGENTS.test(line);

const undated = (line) => line.replace(DATE_OR_TIME, '');
const numbersIn = (line) => (undated(line).match(/\d+/g) ?? []).map(Number);

/** The tasks a heading of State names when it names more than one, none for the heading of one task with a number in its title. */
const severalTasks = (line) => numbersIn(SEVERAL_TASKS.exec(undated(line))?.[0] ?? '');

const isKnownSection = (name) => [...HEADINGS, ...STATE_HEADINGS].includes(name);

/** The lines of State, those before the first section too, up to the next section the kit writes; throws when no heading of State is found. */
function stateLines(text) {
  let inState = true;
  let found = false;
  const lines = text.split(/\r?\n/).filter((line) => {
    const name = SECTION.exec(line)?.[1];
    if (!isKnownSection(name)) return inState;
    inState = STATE_HEADINGS.includes(name);
    found ||= inState;
    return false;
  });
  if (!found) throw new Error('The run journal has no section State.');
  return lines;
}

/** The agent lines of State not ended as `agents`, each `{issue, id, role}`, and as `odd`, each `{issues, line}`, the lines on an agent or a task in another form than the kit writes. */
export function readState(text) {
  const agents = [];
  const odd = [];
  let issue = null;
  for (const line of stateLines(text)) {
    const task = TASK.exec(line);
    const several = severalTasks(line);
    if (several.length > 0) {
      odd.push({ issues: several, line: line.trim() });
      issue = null;
    } else if (task) issue = Number(task[1]);
    else if (HEADING.test(line)) odd.push({ issues: numbersIn(line), line: line.trim() });
    else if (issue !== null && AGENT_LIKE.test(line) && !isEnded(line)) {
      const agent = ENDED.test(line) ? null : agentOf(line);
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
