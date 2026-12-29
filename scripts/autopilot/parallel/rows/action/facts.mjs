// What the rules read of a row beside its marks: its issue, its files, its blockers, its open question, and its part of the run journal.

import { openQuestions } from '../../../service/state/questions.mjs';
import { issueRead } from '../../issues.mjs';
import { withRecorded } from '../../waits/recorded.mjs';
import { pathsOf } from './files.mjs';
import { readJournal } from './journal.mjs';

/** What `look` answers, or null when it throws. */
function orNull(look) {
  try {
    return look();
  } catch {
    return null;
  }
}

/** The questions the owner has not answered, or null when they cannot be read. */
export const unanswered = ({ stateDir, stateLock }) => orNull(() => openQuestions(stateDir, stateLock).filter(({ answeredBy }) => answeredBy === undefined));

export const isOf = (number) => ({ issue }) => Number(issue) === Number(number);

const partOf = ({ agents, ended, launches, odd, ...events }, number) => ({
  ...events,
  everyAgent: agents,
  agents: agents.filter(isOf(number)),
  ended: ended.filter(isOf(number)),
  launches: launches.filter(isOf(number)),
  odd: odd.filter(({ issues }) => issues.includes(Number(number))).map(({ line }) => line),
});

/** The reader of one row's facts, with the main folder as `root`, each null when it cannot be read: `issue` with its labels and body, `files` the paths it names, null without the section too, `questions` the unanswered ones on it, `blockers()`, the waits its `lines()` name and all its `waits()`, the blockers outside among them, read when asked for, and `journal` with its `agents` at work, the `ended` ones, its waiting `launches`, its `odd` lines, `everyAgent` at work on any task and the `events` of the run. */
export function factsReader(context, { read, blockersOf, waitsOf }) {
  const { root } = context;
  const questions = unanswered(context);
  const journal = orNull(() => readJournal(root));
  return (row) => {
    const issue = read.issues?.get(Number(row.issue)) ?? orNull(() => issueRead(root, row.issue));
    return {
      root,
      row,
      issue,
      files: issue && pathsOf(issue.body),
      questions: questions && questions.filter(isOf(row.issue)),
      blockers: () => blockersOf(row.issue),
      lines: () => waitsOf(row.issue),
      waits: () => withRecorded(waitsOf(row.issue), blockersOf(row.issue)),
      journal: journal && partOf(journal, row.issue),
    };
  };
}
