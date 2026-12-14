// The questions the owner has not answered yet, kept in the state file by issue, one per issue and the newest: `{title, question, options, noTask, session, at}` with the full English words, and `asked: false` until the service has it, outliving the journal and the run; and under `answeredInChat` the last ones the owner answered in the chat, whose buttons stay in the bot.

import { readState } from './file.mjs';

const CHAT_ANSWERS_KEPT = 20;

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
export const openQuestion = (stateDir, issue, clock) => questionIn(readState(stateDir, clock), issue);

const findEntry = (data, issue) => entriesOf(data).find(([key]) => Number(key) === Number(issue)) ?? null;

/** True for a question the service has and the owner has not answered. */
export const isWaiting = ({ asked, answeredBy }) => asked !== false && answeredBy === undefined;

const chatAnswersOf = ({ answeredInChat }) => (Array.isArray(answeredInChat) ? answeredInChat : []).filter(isEntry);

/** The questions of `issue` in the state `data` the owner answered in the chat, newest first, each with the `answer` and `answeredAt`. */
export const chatAnswersIn = (data, issue) => chatAnswersOf(data).filter((entry) => Number(entry.issue) === Number(issue)).map((entry) => ({ ...asQuestion([entry.issue, entry]), answer: String(entry.answer ?? '') })).reverse();

/** Puts the question into the state `data`, in place of an older one of the same issue: it belongs to no task when that one did, and has `olderOpen: true` when the owner can still answer that one. */
export function keepQuestion(data, { issue, ...entry }) {
  const older = findEntry(data, issue)?.[1];
  const noTask = entry.noTask === true || older?.noTask === true;
  const olderOpen = chatAnswersIn(data, issue).length > 0 || (older !== undefined && (isWaiting(older) || older.olderOpen === true));
  setEntries(data, [...entriesOf(data).filter(([key]) => Number(key) !== Number(issue)), [String(issue), { ...entry, noTask, ...(olderOpen ? { olderOpen } : {}) }]]);
}

/** Puts the question into the state `data` as one the service does not have yet, unless the owner has another one of the same issue. */
export function keepUnasked(data, question) {
  const found = findEntry(data, question.issue);
  if (!found || found[1].asked === false) keepQuestion(data, { ...question, asked: false });
}

/** The question of `issue` in the state `data`, or null. */
export function questionIn(data, issue) {
  const found = findEntry(data, issue);
  return found && asQuestion(found);
}

/** Notes in the state `data` that the event `id` answers the question of `issue`, when one is kept. */
export function noteAnswer(data, issue, id) {
  const found = findEntry(data, issue);
  if (found) found[1].answeredBy = id;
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

/** Closes the open question in the state `data` and keeps it as answered in the chat with `answer`, forgetting all but the last 20. */
export function closeInChat(data, { issue, title, question, options, noTask, at }, answer) {
  dropQuestions(data, [{ issue, at }]);
  data.answeredInChat = [...chatAnswersOf(data), { issue, title, question, options, noTask: noTask === true, answer, answeredAt: new Date().toISOString() }].slice(-CHAT_ANSWERS_KEPT);
}
