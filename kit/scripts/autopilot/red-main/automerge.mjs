// The step `automerge [resume]`: whether merges by the session are paused, and the refusal of a session that would lift the pause itself, which asks the owner again when the question is not open.

import { reasonOf } from '../issues/args.mjs';
import { askPause, pauseOf, questionOpen } from './pause.mjs';

const USAGE = 'Usage: automerge [resume]';

export const ONLY_OWNER = 'Only the owner resumes merges by the session: answer the pause question in the bot.';

export async function automergeStep(context, args) {
  const [word, ...rest] = args;
  if (rest.length > 0 || (word !== undefined && word !== 'resume')) return { ok: false, reason: USAGE };
  let pause;
  try {
    pause = pauseOf(context);
  } catch (error) {
    return { ok: false, retry: true, reason: `Whether merges by the session are paused cannot be read: ${reasonOf(error)}. Call automerge again.` };
  }
  if (!pause) return { ok: true, paused: false };
  const shown = { paused: true, pausedFor: pause.reason, sha: pause.sha, ...(pause.issue ? { issue: pause.issue } : {}) };
  if (word === undefined) return { ok: true, ...shown };
  const asked = questionOpen(context, pause) ? {} : await askPause(context, pause);
  return { ok: false, ...shown, ...asked, reason: ONLY_OWNER };
}
