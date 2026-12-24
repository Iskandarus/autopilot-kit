// What the rules read of a row beside its marks: its issue, its open question, and its agents and events in the run journal.

import { readFileSync } from 'node:fs';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { tasksInFlight } from '../../../run/in-flight/tasks.mjs';
import { currentJournal, eventsPathOf } from '../../../run/journal.mjs';
import { openQuestions } from '../../../service/state/questions.mjs';
import { issueRead } from '../../issues.mjs';

/** What `look` answers, or null when it throws. */
function orNull(look) {
  try {
    return look();
  } catch {
    return null;
  }
}

function readJournal(root) {
  const path = currentJournal(root);
  if (!path) return { tasks: [], events: [] };
  return { tasks: tasksInFlight(readFileSync(path, 'utf8')), events: readEvents(eventsPathOf(path)).events };
}

const isOf = (number) => ({ issue }) => Number(issue) === Number(number);

const agentsAtWork = (tasks, number) => tasks.filter(isOf(number)).flatMap(({ agents }) => agents).filter(({ ended }) => !ended);

/** The reader of one row's facts: `issue` with its labels and body, `questions` the unanswered ones on it, and `journal` with its `agents` at work and the `events` of the run; each null when it cannot be read. */
export function factsReader({ root, stateDir, stateLock }, read) {
  const questions = orNull(() => openQuestions(stateDir, stateLock).filter(({ answeredBy }) => answeredBy === undefined));
  const journal = orNull(() => readJournal(root));
  return (row) => ({
    row,
    issue: read.issues?.get(Number(row.issue)) ?? orNull(() => issueRead(root, row.issue)),
    questions: questions && questions.filter(isOf(row.issue)),
    journal: journal && { agents: agentsAtWork(journal.tasks, row.issue), events: journal.events },
  });
}
