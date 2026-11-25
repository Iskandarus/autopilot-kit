// The ask step: the question reaches the issue and the bot only once the decisions files were checked for an entry that answers it.

import { readEvents } from '../analyze/read/journal.mjs';
import { commentOnce, issueView, questionMark } from '../parallel/issues.mjs';
import { handOverOrRetry } from '../parallel/tasks.mjs';
import { relatedDecisions } from '../run/decisions/related.mjs';
import { logEvent } from '../run/events.mjs';
import { currentJournal, eventsPathOf } from '../run/journal.mjs';
import { markPosted, wasPosted } from '../service/state.mjs';
import { splitFlags } from './flags.mjs';
import { questionPlan } from './question.mjs';

const QUESTION_LENGTH = 200;
const REPEAT = 'a decisions file has entries that share words with the question, listed in decisions. Nothing was posted. If one answers it, act on it and do not ask; otherwise call ask again with --decisions-read.';

export const sessionData = () => (process.env.CLAUDE_CODE_SESSION_ID ? { session: process.env.CLAUDE_CODE_SESSION_ID } : {});

export function askedQuestion(root, issue) {
  const journal = currentJournal(root);
  if (!journal) return null;
  const asked = readEvents(eventsPathOf(journal)).events.filter((event) => event.event === 'ask' && String(event.issue) === String(issue) && event.question);
  return asked.at(-1)?.question ?? null;
}

export async function askStep(context, args) {
  const { root, service } = context;
  const split = splitFlags(args);
  if (split.error) return { ok: false, reason: split.error };
  const [number, question, ...options] = split.words;
  const plan = questionPlan({ question, options, flags: split.flags });
  if (plan.refusal) return { ok: false, reason: plan.refusal };
  const decisions = relatedDecisions(root, question);
  if (decisions.length > 0 && !split.flags.decisionsRead) return { ok: false, decisions, reason: REPEAT };
  commentOnce(root, number, question, questionMark(question));
  const posted = `question ${number} ${questionMark(question)}`;
  if (!wasPosted(context.stateDir, posted)) {
    const { url, title } = issueView(root, number);
    try {
      await service.postQuestion({ issue: Number(number), title: plan.ruTitle ?? title, question: plan.question, options: plan.options, url });
    } catch (error) {
      return { ok: false, retry: true, reason: `The question is on the issue, but the service did not take it: ${error.message}. Call ask again once it answers; the comment is not repeated.` };
    }
    markPosted(context.stateDir, posted);
  }
  const refusal = await handOverOrRetry(context, number, 'ask', posted);
  if (refusal) return refusal;
  const oneLine = question.replace(/\s+/g, ' ').trim().slice(0, QUESTION_LENGTH);
  logEvent(root, 'ask', { issue: Number(number), question: oneLine, ...(decisions.length > 0 ? { decisions } : {}), ...sessionData() });
  return { ok: true };
}
