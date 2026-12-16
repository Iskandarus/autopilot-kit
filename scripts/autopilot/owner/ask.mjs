// The ask step: the question reaches its issue and the bot only once the decisions files were checked for an entry that answers it; with --new the step makes the issue of a question that belongs to no task.

import { commentOnce, issueRead, questionMark } from '../parallel/issues.mjs';
import { STATUS, readCardOrThrow } from '../parallel/project.mjs';
import { handOverOrRetry } from '../parallel/tasks.mjs';
import { relatedDecisions } from '../run/decisions/related.mjs';
import { logEvent } from '../run/events.mjs';
import { keep, markPosted, proveWritable, updateState, wasPosted } from '../service/state.mjs';
import { keepQuestion, keepUnasked, openQuestion } from '../service/state/questions.mjs';
import { retryBeforePost } from './before-post.mjs';
import { splitFlags } from './flags.mjs';
import { QUESTION_OPTIONS, questionPlan } from './question.mjs';
import { isQuestionBody, lineOf, placeRefusal, questionIssue, takeTitle } from './questions/issue.mjs';
import { questionLine } from './questions/open.mjs';
import { causeOf, isRefusal } from './questions/refused.mjs';

const REPEAT = 'a decisions file has entries that share words with the question, listed in decisions. Nothing was posted. If one answers it, act on it and do not ask; otherwise call ask again with --decisions-read.';

export const sessionData = () => (process.env.CLAUDE_CODE_SESSION_ID ? { session: process.env.CLAUDE_CODE_SESSION_ID } : {});

/** Logs the event of a post the service has just taken; one that cannot be written only warns, so the hand-over goes on. */
export function logPost(root, step, data) {
  try {
    logEvent(root, step, { ...data, ...sessionData() });
  } catch (error) {
    console.warn(`The ${step} event of issue ${data.issue} was not written: ${error.message}. The owner has the post all the same; the figures of the run miss it${step === 'ask' ? ', and the answer may come back with an older question' : ''}.`);
  }
}

const postedKey = (number, question) => `question ${number} ${questionMark(question)}`;

const entryOf = (number, title, { plan, question, options, noTask }) => ({ issue: Number(number), title: plan.ruTitle ?? title, question, options: options.slice(0, QUESTION_OPTIONS), noTask, session: sessionData().session ?? null, at: new Date().toISOString() });

function notTaken(error) {
  if (isRefusal(error)) return { ok: false, reason: `The question is on the issue, but the service refused what was sent: ${causeOf(error)}. The same words are refused again: fix what it names and call ask again; with the same English question the comment is not repeated.` };
  return { ok: false, retry: true, reason: `The question is on the issue, but the service did not take it: ${error.message}. Call ask again once it answers; the comment is not repeated.` };
}

/** Puts the question on the issue and in the bot and hands the card over, going on after what an earlier call has done. */
async function deliver(context, number, asked) {
  const { root, service, stateDir, stateLock } = context;
  const { plan, question, decisions } = asked;
  commentOnce(root, number, question, questionMark(question));
  const posted = postedKey(number, question);
  let marked = {};
  if (!wasPosted(stateDir, posted, stateLock)) {
    const { url, title, body } = issueRead(root, number);
    const entry = entryOf(number, title, { ...asked, noTask: asked.noTask || isQuestionBody(body) });
    proveWritable(stateDir, stateLock);
    try {
      await service.postQuestion({ issue: Number(number), title: plan.ruTitle ?? title, question: plan.question, options: plan.options, url });
    } catch (error) {
      return notTaken(error);
    }
    marked = keep(() => markPosted(stateDir, posted, {}, stateLock, (data) => keepQuestion(data, entry)));
    logPost(root, 'ask', { issue: Number(number), question: questionLine(question), title: entry.title, ...(entry.options.length > 0 ? { options: entry.options } : {}), ...(decisions.length > 0 ? { decisions } : {}), ...(entry.noTask ? { noTask: true } : {}) });
  }
  const { refusal, ...kept } = await handOverOrRetry(context, number, 'ask', posted, marked);
  return refusal ?? { ok: true, ...kept };
}

/** The answer for a question the owner has already: one the state file holds, or one whose mark was lost after its card moved to the owner, which is kept again; null when there is something left to do. Throws when the card that tells it cannot be read. */
function askedAlready({ root, stateDir, stateLock }, { issue, title }, asked) {
  if (wasPosted(stateDir, postedKey(issue, asked.question), stateLock)) return null;
  const kept = openQuestion(stateDir, issue, stateLock);
  if (kept && kept.question !== asked.question) return null;
  if (kept && kept.asked !== false) return { ok: true, already: true };
  if (readCardOrThrow(root, issue)?.status !== STATUS.owner) return null;
  return { ok: true, already: true, ...keep(() => updateState(stateDir, (data) => keepQuestion(data, entryOf(issue, title, asked)), stateLock)) };
}

async function withIssue(issue, step) {
  let answer;
  try {
    answer = await retryBeforePost('ask', step);
  } catch (error) {
    answer = { ok: false, retry: true, reason: `The question was not handed over: ${lineOf(error)}. Call ask again; nothing is posted twice.` };
  }
  const { ok, ...rest } = answer;
  return { ok, issue, ...rest };
}

async function askNew(context, title, asked) {
  const { root, stateDir, stateLock } = context;
  proveWritable(stateDir, stateLock);
  const isKept = (number) => {
    const kept = openQuestion(stateDir, number, stateLock);
    return kept?.noTask === true && kept.question === asked.question;
  };
  let found;
  try {
    found = questionIssue(root, title, asked.question, isKept);
  } catch (error) {
    return { ok: false, retry: true, reason: `The issue for the question could not be found or made: ${lineOf(error)}. Nothing was sent to the owner. Call ask again; an issue that was made all the same is used then.` };
  }
  if (found.refusal) return { ok: false, issue: found.issue, reason: found.refusal };
  return withIssue(found.issue, async () => {
    const already = found.made ? null : askedAlready(context, found, asked);
    if (already) return already;
    const unasked = entryOf(found.issue, title, { ...asked, plan: {} });
    keep(() => updateState(stateDir, (data) => keepUnasked(data, unasked), stateLock));
    return deliver(context, found.issue, asked);
  });
}

async function ask(context, args) {
  const { title, rest } = takeTitle(args);
  const split = splitFlags(rest);
  if (split.error) return { ok: false, reason: split.error };
  const refusal = placeRefusal(title, split.words);
  if (refusal) return { ok: false, reason: refusal };
  const [question, ...options] = title === null ? split.words.slice(1) : split.words;
  const plan = questionPlan({ question, options, title, flags: split.flags });
  if (plan.refusal) return { ok: false, reason: plan.refusal };
  const decisions = relatedDecisions(context.root, question);
  if (decisions.length > 0 && !split.flags.decisionsRead) return { ok: false, decisions, reason: REPEAT };
  const asked = { plan, question, options, decisions, noTask: title !== null };
  return title === null ? deliver(context, split.words[0], asked) : askNew(context, title, asked);
}

export const askStep = (context, args) => retryBeforePost('ask', () => ask(context, args));
