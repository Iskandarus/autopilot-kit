// What the open questions give the other steps: the list and the notice line of start, the issues unplaced leaves alone, and the words next puts beside an answer.

import { readEvents } from '../../analyze/read/journal.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { readRows } from '../../parallel/rows/read.mjs';
import { currentJournal, eventsPathOf } from '../../run/journal.mjs';
import { keep, tryRead, updateState } from '../../service/state.mjs';
import { dropQuestions, isWaiting, noteAnswer, openQuestions, questionIn } from '../../service/state/questions.mjs';
import { text } from '../../service/texts.mjs';

const QUESTION_LENGTH = 200;
const NAMED = 5;

const oneLine = (words) => words.replace(/\s+/g, ' ').trim();

/** The question on one line, cut to the length the event log keeps. */
export const questionLine = (question) => oneLine(question).slice(0, QUESTION_LENGTH);

function loggedQuestion(root, issue) {
  const journal = currentJournal(root);
  if (!journal) return null;
  const asked = readEvents(eventsPathOf(journal)).events.filter((event) => event.event === 'ask' && String(event.issue) === String(issue) && event.question);
  return asked.at(-1)?.question ?? null;
}

/** The change of the state that settles the question an answer on `issue` is for and returns its `{question, options, noTask}`: in full, or only the question of this run's log when that names another one or none was kept. An option `pressed` that only an older question still open can have leaves the newest one open and brings no words. */
export function settleQuestion(root, { issue, id, pressed }) {
  const logged = loggedQuestion(root, issue);
  return (data) => {
    const kept = questionIn(data, issue);
    const isNewest = kept !== null && (logged === null || logged === questionLine(kept.question));
    const noTask = kept?.noTask === true ? { noTask: true } : {};
    if (isNewest && kept.olderOpen === true && pressed !== null && !kept.options.some((option) => oneLine(option) === oneLine(pressed))) return noTask;
    noteAnswer(data, issue, id);
    if (!isNewest) return logged ? { question: logged } : {};
    return { question: kept.question, ...(kept.options.length > 0 ? { options: kept.options } : {}), ...noTask };
  };
}

/** The open questions of no task as a map by issue. */
export const noTaskQuestions = ({ stateDir, stateLock }) => new Map(openQuestions(stateDir, stateLock).filter(({ noTask }) => noTask === true).map((question) => [question.issue, question]));

function listed({ issue, title, question, options, at, session, asked }, status) {
  const unasked = asked === false && status !== STATUS.owner;
  return { issue, title, question: unasked ? question : questionLine(question), options, at, session, status, ...(unasked ? { asked: false } : {}) };
}

function noticeLines(open) {
  const waiting = open.filter(({ status, asked }) => asked !== false && (status === null || status === STATUS.owner));
  if (waiting.length === 0) return [];
  return [text('startOpenQuestions', { count: waiting.length, questions: waiting.slice(0, NAMED).map(({ issue, title }) => `#${issue} ${oneLine(title)}`).join('; ') })];
}

/** The open questions for start as `{answer, notice}`: the keys of its answer, with `openQuestions` only when there are any, and the lines of its notice; a question whose issue is closed is forgotten. */
export function questionsAtStart({ root, stateDir, stateLock }) {
  const { value: kept, unread } = tryRead(() => openQuestions(stateDir, stateLock));
  if (unread) return { answer: { openQuestionsNotRead: unread }, notice: [] };
  if (kept.length === 0) return { answer: {}, notice: [] };
  const { issues } = readRows(root, kept);
  const closed = kept.filter(({ issue }) => issues?.get(issue)?.open === false);
  const dropped = closed.length > 0 ? keep(() => updateState(stateDir, (data) => dropQuestions(data, closed), stateLock)) : {};
  const open = kept.filter((question) => !closed.includes(question)).map((question) => {
    const read = issues?.get(question.issue);
    return listed(question, read ? read.card?.status ?? '' : null);
  });
  return { answer: { ...(open.length > 0 ? { openQuestions: open } : {}), ...dropped }, notice: noticeLines(open) };
}

/** The answer keys of a handoff for the questions that wait for the owner, from the state alone: `openQuestions: [{issue, title}]` only when there are any. */
export function questionsWaiting({ stateDir, stateLock }) {
  if (!stateDir) return {};
  const { value, unread } = tryRead(() => openQuestions(stateDir, stateLock).filter(isWaiting));
  if (unread) return { openQuestionsNotRead: unread };
  return value.length > 0 ? { openQuestions: value.map(({ issue, title }) => ({ issue, title })) } : {};
}
