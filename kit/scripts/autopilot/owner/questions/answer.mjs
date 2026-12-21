// The owner's answer to a question, the same from the bot and from the chat: the words on the issue once, the card back to Todo, the event in the log and the item the Lead reads.

import { commentOnce, issueState, questionHash } from '../../parallel/issues.mjs';
import { STATUS, readCardOrThrow } from '../../parallel/project.mjs';
import { moveTaskOrFail } from '../../parallel/tasks.mjs';
import { liftOnPress } from '../../red-main/pause.mjs';
import { logEvent, logOwnerEvent } from '../../run/events.mjs';
import { clearPostedOf, proveWritable } from '../../service/state.mjs';
import { closeInChat } from '../../service/state/questions.mjs';
import { lineOf } from './issue.mjs';
import { lateAnswer, questionInChat, settleQuestion } from './open.mjs';

export const DECIDE = 'If this answer holds beyond its task, add it to the decisions files with decide (--for the roles it concerns) in one short line before going on.';

const USAGE = 'Name the issue and the owner\'s words: answered <issue> "<answer>".';

const postAnswer = (root, issue, text, { isOption, mark }) => commentOnce(root, issue, `${isOption ? "Owner's answer:" : "Owner's answer (in Russian):"}\n\n${text}`, mark);

const itemOf = (issue, answer, words, open) => ({ issue, answer, ...words, ...(open ? {} : { issueClosed: true }), decide: DECIDE });

/** Carries out an `answer` event of the bot, its words on the issue before the card, and returns its item, with `cardUnarchived: true` when the card was brought out of the archive and `mergesResumed: true` when it was the owner's Resume of paused merges by the session; one on a closed issue moves nothing, and neither does one for a question answered in the chat already, which brings those words as `before`. */
export async function takePress(context, { id, at, issue, data }) {
  const isOption = data.kind ? data.kind !== 'text' : (data.option ?? null) !== null;
  const pressed = isOption ? data.text : null;
  const late = lateAnswer(context, { issue, pressed, at });
  const { open } = issueState(context.root, issue);
  const words = late ?? clearPostedOf(context.stateDir, issue, context.stateLock, settleQuestion(context.root, { issue, id, pressed }));
  postAnswer(context.root, issue, data.text, { isOption, mark: `event ${id}` });
  const moved = !late && open ? await moveTaskOrFail(context, issue, 'todo') : {};
  const resumed = isOption && liftOnPress(context, issue, pressed);
  logOwnerEvent(() => logEvent(context.root, 'answered', { issue }), `answered event of issue ${issue}`, 'The answer is acknowledged all the same; the figures of the run miss it.');
  return { ...itemOf(issue, data.text, words, open), ...(moved.cardUnarchived ? { cardUnarchived: true } : {}), ...(resumed ? { mergesResumed: true } : {}) };
}

function logChatAnswer(root, issue) {
  logOwnerEvent(() => logEvent(root, 'answered', { issue, via: 'chat' }), `answered event of issue ${issue}`, 'The answer is recorded all the same; the figures of the run miss it.');
}

const isWaitingCard = (card) => card?.status === STATUS.owner && !card.archived;

const nothingOpen = (issue, last) => ({
  ok: false,
  reason: `Issue ${issue} has no open question, so nothing was recorded. Put a word of the owner on a task with comment.`,
  ...(last ? { lastAnswer: { question: last.question, answer: last.answer, at: last.answeredAt } } : {}),
});

async function takeChatAnswer(context, issue, text) {
  const { root, stateDir, stateLock } = context;
  proveWritable(stateDir, stateLock);
  const { open, words, isOption, last } = questionInChat(context, issue, text);
  if (!open) return nothingOpen(issue, last);
  postAnswer(root, issue, text, { isOption, mark: `chat ${questionHash(`${open.at}\n${text}`)}` });
  const issueOpen = issueState(root, issue).open;
  if (issueOpen && isWaitingCard(readCardOrThrow(root, issue))) await moveTaskOrFail(context, issue, 'todo');
  clearPostedOf(stateDir, issue, stateLock, (data) => closeInChat(data, open, text));
  logChatAnswer(root, issue);
  return { ok: true, ...itemOf(issue, text, words, issueOpen) };
}

/** The step `answered N "<the owner's words>"`: closes the open question of the issue with an answer given in the chat; a call that was cut or refused with `retry` goes on when repeated with the same words. */
export async function answeredStep(context, args) {
  const [number = '', text = ''] = args;
  if (args.length !== 2 || !/^[1-9]\d*$/.test(number) || text.trim() === '') return { ok: false, reason: USAGE };
  try {
    return await takeChatAnswer(context, Number(number), text);
  } catch (error) {
    return { ok: false, retry: true, reason: `The answer is not recorded yet: ${lineOf(error)}. Call answered again with the same words; nothing is posted twice.` };
  }
}
