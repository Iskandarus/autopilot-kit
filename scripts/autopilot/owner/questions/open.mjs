// What the open questions give the other steps: the list and the notice line of start, the issues unplaced leaves alone, and the words that go beside an answer of the bot or of the chat.

import { readEvents } from '../../analyze/read/journal.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { readRows } from '../../parallel/rows/read.mjs';
import { currentJournal, eventsPathOf } from '../../run/journal.mjs';
import { keep, tryRead, updateState } from '../../service/state.mjs';
import { readState } from '../../service/state/file.mjs';
import { chatAnswersIn, dropQuestions, isWaiting, noteAnswer, openQuestions, questionIn } from '../../service/state/questions.mjs';
import { text } from '../../service/texts.mjs';

const QUESTION_LENGTH = 200;
const NAMED = 5;

const oneLine = (words) => words.replace(/\s+/g, ' ').trim();

/** The question on one line, cut to the length the event log keeps. */
export const questionLine = (question) => oneLine(question).slice(0, QUESTION_LENGTH);

const isAsk = ({ event, question }) => event === 'ask' && Boolean(question);

/** The events of this run's log on `issue`; a folder in place of the log holds none, and any other failed read is thrown. */
function loggedEvents(root, issue) {
  const journal = currentJournal(root);
  if (!journal) return [];
  try {
    return readEvents(eventsPathOf(journal)).events.filter((event) => String(event.issue) === String(issue));
  } catch (error) {
    if (error?.code === 'EISDIR') return [];
    throw error;
  }
}

const loggedQuestion = (root, issue) => loggedEvents(root, issue).filter(isAsk).at(-1)?.question ?? null;

/** The question this run's log has on `issue` with no answer after it, as `{question, at}`, or null; `last` is the newest answer of the chat there, whose own event may be missing. */
function openInLog(root, issue, last) {
  const newest = loggedEvents(root, issue).filter((event) => isAsk(event) || event.event === 'answered').at(-1);
  if (!newest || !isAsk(newest) || (last && Date.parse(newest.ts) <= Date.parse(last.answeredAt))) return null;
  return { question: newest.question, at: newest.ts };
}

const hasOption = ({ options }, words) => options.some((option) => oneLine(option) === oneLine(words));

const isNewest = (question, logged) => question !== null && (logged === null || logged === questionLine(question.question));

const isForOlder = (kept, logged, pressed) => isNewest(kept, logged) && kept.olderOpen === true && pressed !== null && !hasOption(kept, pressed);

const noTaskOf = (question) => (question.noTask === true ? { noTask: true } : {});

const wordsOf = (question) => ({ question: question.question, ...(question.options.length > 0 ? { options: question.options } : {}), ...noTaskOf(question) });

/** The change of the state that settles the question an answer on `issue` is for and returns its `{question, options, noTask}`: in full, or only the question of this run's log when that names another one or none was kept. An option `pressed` that only an older question still open can have leaves the newest one open and brings no words. */
export function settleQuestion(root, { issue, id, pressed }) {
  const logged = loggedQuestion(root, issue);
  return (data) => {
    const kept = questionIn(data, issue);
    if (isForOlder(kept, logged, pressed)) return noTaskOf(kept);
    noteAnswer(data, issue, id);
    if (!isNewest(kept, logged)) return logged ? { question: logged } : {};
    return wordsOf(kept);
  };
}

const newestOf = (kept, logged) => (isNewest(kept, logged) ? kept : { ...kept, question: logged, options: [] });

function unkeptQuestion(root, issue, last) {
  const asked = openInLog(root, issue, last);
  return asked && { issue, title: '', options: [], ...asked };
}

/** What words `said` in the chat on `issue` find in the state: the `open` question they answer, named by this run's log when that has a newer one or none was kept, or null, with its `words` for the Lead and whether they are one of its options, and the `last` answer the chat gave there. */
export function questionInChat({ root, stateDir, stateLock }, issue, said) {
  const data = readState(stateDir, stateLock);
  const [last = null] = chatAnswersIn(data, issue);
  const kept = questionIn(data, issue);
  const open = kept === null ? unkeptQuestion(root, issue, last) : newestOf(kept, loggedQuestion(root, issue));
  if (open === null || open.answeredBy !== undefined) return { open: null, last };
  return { open, words: wordsOf(open), isOption: hasOption(open, said), last };
}

const beforeOf = ({ answer, answeredAt }, at) => ({ before: answer, ...(Date.parse(at) < Date.parse(answeredAt) ? { crossed: true } : {}) });

/** The words beside an answer of the bot, made `at`, whose question the chat has answered already: the question as `settleQuestion` gives it, `before` with the answer of the chat, and `crossed: true` when the bot had its answer before the chat's was recorded; null when it is for another question, as it is while this run's log has an open one the state does not hold. */
export function lateAnswer({ root, stateDir, stateLock }, { issue, pressed, at }) {
  const data = readState(stateDir, stateLock);
  const given = chatAnswersIn(data, issue);
  const kept = questionIn(data, issue);
  const logged = loggedQuestion(root, issue);
  const isForNewer = kept === null ? openInLog(root, issue, given[0]) !== null : !isForOlder(kept, logged, pressed);
  if (given.length === 0 || isForNewer) return null;
  const its = pressed === null ? undefined : given.find((question) => hasOption(question, pressed));
  if (its) return { ...wordsOf(its), ...beforeOf(its, at) };
  if (kept !== null || !isNewest(given[0], logged)) return null;
  return { ...(pressed === null ? wordsOf(given[0]) : {}), ...beforeOf(given[0], at) };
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
