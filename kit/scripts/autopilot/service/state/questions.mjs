// The questions the owner has not answered yet, kept in the state file by issue, one per issue and the newest: `{title, question, options, noTask, session, at}` with the full English words, outliving the journal and the run.

import { readState } from './file.mjs';

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const entriesOf = ({ questions }) => Object.entries(isEntry(questions) ? questions : {}).filter(([, entry]) => isEntry(entry));

const asQuestion = ([issue, entry]) => ({ ...entry, issue: Number(issue), title: String(entry.title ?? ''), question: String(entry.question ?? ''), options: Array.isArray(entry.options) ? entry.options : [] });

function setEntries(data, entries) {
  if (entries.length > 0) data.questions = Object.fromEntries(entries);
  else delete data.questions;
}

/** Every open question as its entry with the `issue`, oldest first. */
export const openQuestions = (stateDir, clock) => entriesOf(readState(stateDir, clock)).map(asQuestion).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/** The open question of `issue`, or null. */
export const openQuestion = (stateDir, issue, clock) => openQuestions(stateDir, clock).find((question) => question.issue === Number(issue)) ?? null;

/** Puts the question into the state `data`, in place of an older one of the same issue. */
export function keepQuestion(data, { issue, ...entry }) {
  setEntries(data, [...entriesOf(data).filter(([key]) => Number(key) !== Number(issue)), [String(issue), entry]]);
}

/** Notes in the state `data` that the event `id` answers the question of `issue`, and returns that question, or null when none is kept. */
export function noteAnswer(data, issue, id) {
  const found = entriesOf(data).find(([key]) => Number(key) === Number(issue));
  if (!found) return null;
  found[1].answeredBy = id;
  return asQuestion(found);
}

/** Takes out of the state `data` every answered question but those whose event is still in `unacknowledged`. */
export function dropAnswered(data, unacknowledged) {
  if (data.questions) setEntries(data, entriesOf(data).filter(([, { answeredBy }]) => answeredBy === undefined || unacknowledged.has(answeredBy)));
}

/** Takes the `questions` out of the state `data`, but none asked anew on the same issue since they were read. */
export function dropQuestions(data, questions) {
  const gone = new Map(questions.map(({ issue, at }) => [issue, at]));
  setEntries(data, entriesOf(data).filter(([key, { at }]) => !gone.has(Number(key)) || gone.get(Number(key)) !== at));
}
