// A question on a task with the answer of the chat and a later press in the bot, and the comments, the card and the log they leave.

import { questionRun, TASK } from '../support.mjs';
import { readEvents } from '../../../../analyze/read/journal.mjs';
import { eventsPathOf, startJournal } from '../../../../run/journal.mjs';
import { steps } from '../../../../skill.mjs';

export const NAME_QUESTION = 'Which name?';
export const NAMES = ['Rename (recommended)', 'Keep the name', 'Rename'];

/** A run with its journal, and the calls the cases make in it. */
export async function chatRun() {
  const run = await questionRun();
  const journal = startJournal(run.context.root);
  const commentsOf = (issue) => run.github.comments.filter((comment) => comment.issue === issue).map(({ text }) => text);
  return {
    ...run,
    commentsOf,
    answered: (...args) => steps.answered(run.context, args),
    next: () => steps.next(run.context),
    moveTo: (step, issue = TASK) => steps.status(run.context, [String(issue), step]),
    press: (option, text, fields = {}) => run.service.addEvent('answer', { issue: TASK, data: { kind: 'option', option, text }, ...fields }),
    type: (text) => run.service.addEvent('answer', { issue: TASK, data: { kind: 'text', text } }),
    logged: () => readEvents(eventsPathOf(journal)).events.filter(({ event }) => event === 'answered'),
  };
}
