// What the rules read of a row in flight beside the facts of every row, each read when a rule first asks for it: its events in every run journal, its branch and worktree, its card and its pull request.

import { config } from '../../../../config/active.mjs';
import { once } from '../../../../gh-rest/once.mjs';
import { sharedReads } from '../../../../owner/merge/review.mjs';
import { begunTask, worktreeRefusal } from '../../../../push/task.mjs';
import { git } from '../../../../shell.mjs';
import { eventLogs, ofIssue } from '../../../testing/verdicts.mjs';
import { pullOfTask } from './pull.mjs';
import { readVerdict } from './verdict.mjs';

/** The logs with the one of the open run last, whatever its name: a clock set back gives it an earlier one than an older run has. */
const openLast = (logs, openLog) => [...logs.filter(({ name }) => name !== openLog), ...logs.filter(({ name }) => name === openLog)];

/** The event logs that hold a line that cannot be read and may tell of the task: the one of the open run and those with events of the task. */
const tornLogs = (logs, issue, openLog) => logs.filter(({ name, events, skippedLines }) => skippedLines > 0 && (name === openLog || ofIssue(events, issue).length > 0));

/** The reader of the facts of a row in flight over those `factsOf` gives: `own` its events, oldest first, `torn` the logs with lines that cannot be read, `task` its branch and worktree, `refusal` why that worktree cannot be pushed or reviewed, `head` its commit, `card` from the read of the board, `pull`, the `verdict` on it and the `context` of the steps with the `reads` every row shares. */
export function flightReader(context, factsOf, { read }) {
  const logs = once(() => eventLogs(context.root));
  const shared = { ...context, reads: sharedReads(context.root) };
  return (row) => {
    const facts = factsOf(row);
    const { root, stateDir, stateLock } = context;
    const own = once(() => ofIssue(openLast(logs(), facts.journal?.eventsFile).flatMap(({ events }) => events), row.issue));
    const task = once(() => begunTask(root, Number(row.issue)));
    const pull = once(() => pullOfTask(root, own(), task().branch));
    return {
      ...facts,
      stateDir,
      stateLock,
      context: shared,
      launchOn: config().flow.launch === true,
      own,
      task,
      torn: () => tornLogs(logs(), row.issue, facts.journal?.eventsFile),
      refusal: once(() => worktreeRefusal(Number(row.issue), task())),
      head: once(() => git(['rev-parse', 'HEAD'], task().worktree)),
      card: () => read.issues?.get(Number(row.issue))?.card ?? null,
      pull,
      verdict: once(() => readVerdict(shared, pull().pull)),
    };
  };
}
