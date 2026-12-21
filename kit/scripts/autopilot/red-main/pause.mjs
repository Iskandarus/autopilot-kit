// The pause of merges by the session while main is red: kept in the run state, asked of the owner on an issue of its own, and lifted only by the owner's Resume in the bot.

import { askStep } from '../owner/ask.mjs';
import { logEvent, logOwnerEvent } from '../run/events.mjs';
import { keep, openState, updateState } from '../service/state.mjs';
import { openQuestion, isWaiting } from '../service/state/questions.mjs';
import { text } from '../service/texts.mjs';

const KEY = 'mergesPaused';
const LISTED = 10;
const SUBJECT_LIMIT = 100;
const SHORT = 12;

export const RESUME = 'Resume merges by the session';
const KEEP_PAUSED = 'Keep merges by the session paused (recommended)';

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The pause kept in the state `data`, or null. */
export const pauseIn = (data) => (isEntry(data[KEY]) && typeof data[KEY].reason === 'string' ? data[KEY] : null);

/** The pause of merges by the session, or null; throws when the state cannot be read. */
export const pauseOf = ({ stateDir, stateLock }) => pauseIn(openState(stateDir, stateLock).data);

const MERGER = { true: 'by the session', false: 'by the owner', null: 'merger unknown' };

const mergeLine = ({ sha, subject, auto }) => `- ${sha.slice(0, SHORT)} ${subject.slice(0, SUBJECT_LIMIT)} (${MERGER[auto ?? null]})`;

function mergeLines(merges) {
  const shown = merges.slice(0, LISTED).map(mergeLine);
  return merges.length > LISTED ? [...shown, `- and ${merges.length - LISTED} more`] : shown;
}

/** The arguments of `ask --new` for the pause: the English title, question and options, the Russian ones for the bot. */
function askArgs({ reason, sha, failures, merges }) {
  const values = { sha: sha.slice(0, SHORT), failures: failures.join(', ') };
  const lines = mergeLines(merges);
  const question = [`Main is red at ${values.sha} on ${values.failures}, and merges by the session are paused: ${reason}.`, '', 'The merges since the last green commit:', ...lines, '', 'Until you answer Resume in the bot, every pull request goes to you on a card.'].join('\n');
  return [
    '--new', `Merges by the session are paused: main is red at ${values.sha}`, question, KEEP_PAUSED, RESUME,
    '--ru-title', text('mergesPausedTitle', values),
    '--ru-question', text('mergesPausedQuestion', { ...values, merges: lines.join('\n') }),
    '--ru-option', text('mergesPausedKeep'), '--ru-option', text('mergesPausedResume'),
    '--decisions-read',
  ];
}

const keepIssue = (context, at, issue) => keep(() => updateState(context.stateDir, (data) => {
  if (pauseIn(data)?.at === at) data[KEY].issue = issue;
}, context.stateLock));

/** Asks the owner the question of `pause`, keeping its issue: `{asked: issue}`, or `{askFailed}` with the reason. */
export async function askPause(context, pause) {
  const asked = await askStep(context, askArgs(pause));
  if (!asked.ok) return { askFailed: asked.reason };
  return { asked: asked.issue, ...keepIssue(context, pause.at, asked.issue) };
}

/** Whether the owner has the question of `pause` open in the bot. */
export function questionOpen(context, pause) {
  if (!pause.issue) return false;
  const question = openQuestion(context.stateDir, pause.issue, context.stateLock);
  return question !== null && isWaiting(question);
}

const pauseAnswer = (pause, more) => ({ red: true, paused: true, reason: pause.reason, ...(pause.issue ? { issue: pause.issue } : {}), ...more });

/** Pauses merges by the session for `red`, unless they are paused already, and asks the owner when the question is not open: the answer baseline adds. */
export async function pauseMerges(context, { reason, sha, failures, merges }) {
  let pause = null;
  const kept = keep(() => updateState(context.stateDir, (data) => {
    data[KEY] = pauseIn(data) ?? { reason, sha, failures, merges, at: new Date(context.now?.() ?? Date.now()).toISOString() };
    pause = data[KEY];
  }, context.stateLock));
  if (!pause || kept.stateNotKept) return { red: true, paused: false, reason, ...kept };
  if (questionOpen(context, pause)) return pauseAnswer(pause, kept);
  const asked = await askPause(context, pause);
  return pauseAnswer({ ...pause, issue: asked.asked ?? pause.issue }, { ...kept, ...asked });
}

/** Lifts the pause when the owner pressed Resume in the bot on its question of `issue`: true when it was lifted. */
export function liftOnPress(context, issue, pressed) {
  if (pressed !== RESUME) return false;
  let lifted = false;
  updateState(context.stateDir, (data) => {
    if (pauseIn(data)?.issue !== Number(issue)) return;
    delete data[KEY];
    lifted = true;
  }, context.stateLock);
  if (lifted) logOwnerEvent(() => logEvent(context.root, 'merges_resumed', { issue: Number(issue) }), `merges_resumed event of issue ${issue}`, 'The pause is lifted all the same; the figures of the run miss it.');
  return lifted;
}
