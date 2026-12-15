// The number of tasks at once: the one the user last set, kept in the run state of the main folder, else the one the configuration names.

import { config } from '../../config/active.mjs';
import { keep, setTasksAtOnce, tasksAtOnce, tryRead } from '../../service/state.mjs';

const USAGE = 'Use a whole number above 0, or reset.';
const NUMBER = /^[1-9]\d*$/;
const isWhole = (value) => Number.isSafeInteger(value) && value > 0;

/** `{atOnce, source, configured}`, with a `warning` when the set number could not be read and the configured one is used. */
export function effectiveAtOnce({ stateDir, stateLock }) {
  const configured = config().tasks.atOnce;
  const { value, unread } = tryRead(() => tasksAtOnce(stateDir, stateLock));
  if (unread !== undefined) return { atOnce: configured, source: 'configuration', configured, warning: `The set number of tasks at once could not be read, so the configured ${configured} is used.` };
  if (isWhole(value)) return { atOnce: value, source: 'set', configured };
  return { atOnce: configured, source: 'configuration', configured };
}

/** What `start` prints: the number of tasks at once and where it comes from. */
export function atOnceShown(context) {
  const { atOnce, source } = effectiveAtOnce(context);
  return { atOnce, source };
}

/** Sets the number the user asked for, or goes back to the configured one with `reset`; no argument only reads it. */
export async function tasksAtOnceStep(context, args) {
  const [value] = args;
  if (args.length > 1 || (args.length === 1 && value !== 'reset' && (!NUMBER.test(value) || !isWhole(Number(value))))) return { ok: false, reason: USAGE };
  if (args.length === 1) {
    const { stateNotKept } = keep(() => setTasksAtOnce(context.stateDir, value === 'reset' ? null : Number(value), context.stateLock));
    if (stateNotKept) return { ok: false, retry: true, reason: `The number of tasks at once was not kept: ${stateNotKept}.` };
  }
  const { atOnce, source, configured, warning } = effectiveAtOnce(context);
  return { ok: true, atOnce, source, configured, ...(warning ? { warning } : {}) };
}
