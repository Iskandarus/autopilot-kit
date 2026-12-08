// Records the end of a run `resources run` saw: its history entry, and a lesson when it failed by its method.

import { STOPPED_CODE } from '../lessons/classify.mjs';

export const SEEN_PREFIX = 'run: ';

/** The check a run of `program` with `args` is recorded under when no catalogue entry names it. */
export const seenCheck = (program, args = []) => ({ name: `${SEEN_PREFIX}${[program, ...args].join(' ')}`, command: program, args });

const outcomeOf = ({ timedOut, code, error }) => (timedOut ? 'timedOut' : code === 0 && !error ? 'passed' : 'failed');

/** The function that takes the end of a run `{ code, error, timedOut, stopped, ms, output }`; a run stopped by a signal records nothing. */
export function recorderOf({ check, history = null, lessons = null, limitMs = check.timeoutMs, now = Date.now }) {
  return ({ code, error = null, timedOut = false, stopped = false, ms, output = {} }) => {
    if (stopped || code === STOPPED_CODE) return;
    const outcome = outcomeOf({ timedOut, code, error });
    history?.record(check, { outcome, ms: Math.max(0, Math.round(timedOut && limitMs ? limitMs : ms)), at: new Date(now()).toISOString() });
    const what = timedOut ? `ended after ${Math.round(ms / 60000)} min` : `ended with code ${code ?? 'none'}`;
    lessons?.record(check, { result: { ok: outcome === 'passed', status: code, timedOut, stdout: output.stdout ?? '', stderr: output.stderr ?? '', error }, limitMs, what, at: now() });
  };
}
