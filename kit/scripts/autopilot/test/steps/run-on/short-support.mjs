// The fixture of the short-check cases: a fake runner whose checks take minutes of the queue's clock, the other holders of the processor, and the gates' log text.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { replaceRunner } from '../../../shell.mjs';
import { MINUTE, readState } from '../ready/support.mjs';

export const OTHER = { resource: 'cpu', exclusive: true, holder: 'other', agent: 'core', project: 'kit', what: 'full suite of other', minutes: 20 };

const turns = async () => {
  for (let index = 0; index < 3; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

const ended = (step, timeoutMs) => {
  const durationMs = step.minutes * MINUTE;
  if (step.killed) return { ok: false, status: null, timedOut: false, stdout: '', stderr: '', durationMs };
  if (durationMs > timeoutMs) return { ok: false, status: null, timedOut: true, stdout: '', stderr: '', durationMs: timeoutMs };
  return step.status ? { ok: false, status: step.status, timedOut: false, stdout: '', stderr: '', durationMs } : null;
};

/** Makes each check named in `plan` take the `minutes` of its next step on `clock`, ending at the limit it was given, or when its `signal` or the limit `over` aborts; `before(call)` runs as it starts and `during(call, minute)` after each minute. Answers the calls it got as `{ line, timeoutMs, endTree, ranMs }`. */
export function slowChecks(clock, plan, { before = () => {}, during = () => {} } = {}) {
  const calls = [];
  const take = async (call, step, command, args, options) => {
    await before(calls.length);
    const waited = Math.min(step.minutes * MINUTE, options.timeoutMs);
    for (call.ranMs = 0; call.ranMs < waited;) {
      clock.advance(MINUTE);
      call.ranMs += MINUTE;
      await turns();
      const cut = options.signal?.aborted || options.over?.aborted;
      if (cut && call.ranMs < step.minutes * MINUTE) return { ok: false, status: null, timedOut: !options.signal?.aborted, stdout: '', stderr: '', durationMs: call.ranMs };
      during(calls.length, call.ranMs / MINUTE);
    }
    return ended(step, options.timeoutMs) ?? { ...await inner(command, args, options), durationMs: step.minutes * MINUTE };
  };
  const inner = replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    const steps = plan[line];
    if (!steps) return inner(command, args, options);
    const step = steps[Math.min(calls.filter((call) => call.line === line).length, steps.length - 1)];
    const call = { line, timeoutMs: options.timeoutMs, endTree: options.endTree };
    calls.push(call);
    return take(call, step, command, args, options);
  });
  return calls;
}

/** Another session's exclusive place that holds, and a second that waits behind it; `free()` gives both back. */
export async function otherSessions(queue) {
  const first = await queue.join(OTHER);
  const waiting = queue.join({ ...OTHER, holder: 'other-too' });
  return {
    async free() {
      queue.release(first.key);
      queue.release((await waiting).key);
    },
  };
}

/** Moves `clock` on until `promise` settles. */
export async function settle(promise, clock) {
  let done = false;
  const watched = promise.finally(() => { done = true; });
  for (let turn = 0; turn < 2000 && !done; turn += 1) {
    clock.advance(1000);
    await turns();
  }
  return watched;
}

export const placesOf = (dir, holder) => readState(dir).filter((entry) => entry.holder === holder);

/** The text of every log the gates wrote in the common dir of `github`. */
export function logsText(github) {
  const folder = join(github.commonDir, 'autopilot', 'logs');
  return readdirSync(folder).map((name) => readFileSync(join(folder, name), 'utf8')).join('\n');
}
