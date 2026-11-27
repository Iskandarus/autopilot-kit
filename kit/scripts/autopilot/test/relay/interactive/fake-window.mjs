// A stand-in for the relay's window host: records each window it opens and ends, and writes the planned transcript entries into the sandbox home at the clock times of its plan, so no process starts.
// A plan is { writes: [{ at, file, entries, mtime }], exit: { at, code }, onOpen, onEnd, end }, end being what ending the window returns; file is 'main' for the Lead's transcript or the name of an agent transcript under subagents/.

import { appendFileSync, mkdirSync, utimesSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { POLL_MS } from '../../../relay/session/interactive.mjs';
import { NO_PROGRESS_MS, SECOND, waitFor } from '../wait/wait.mjs';

export { SECOND };
export const MINUTE = 60 * SECOND;

const at = (index) => `2026-10-18T12:00:${String(index % 60).padStart(2, '0')}.000Z`;

export const typed = (text) => ({ type: 'user', message: { role: 'user', content: text }, promptSource: 'typed', timestamp: at(0) });

export const lead = (text, stopReason = 'end_turn', extra = {}) => ({ type: 'assistant', isSidechain: false, message: { role: 'assistant', content: [{ type: 'text', text }], stop_reason: stopReason }, timestamp: at(1), ...extra });

export const turnEnd = (subtype = 'turn_duration') => ({ type: 'system', subtype, durationMs: 1000, timestamp: at(2) });

export const closingText = (status, handedOver) => `Batch over.\n${JSON.stringify({ status, handedOver, agentsRunning: 0 })}`;

function pathOf(projects, id, file) {
  return file === 'main' ? join(projects, `${id}.jsonl`) : join(projects, id, 'subagents', `${file}.jsonl`);
}

function apply(projects, id, { file = 'main', entries = [], mtime }) {
  const path = pathOf(projects, id, file);
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  if (mtime) utimesSync(path, mtime, mtime);
}

export function fakeWindowHost({ clock, projects, plans = [], order = [] }) {
  const opened = [];
  const open = (spec) => {
    const number = opened.length + 1;
    const plan = plans[number - 1] ?? {};
    const id = spec.args[spec.args.indexOf('--session-id') + 1];
    const window = { ...spec, id, ends: 0, openedAt: clock.now() };
    opened.push(window);
    order.push(`open ${number}`);
    let settle = null;
    const ended = new Promise((resolve) => { settle = resolve; });
    const timers = (plan.writes ?? []).map((write) => clock.setTimer(() => apply(projects, id, write), write.at));
    if (plan.exit) timers.push(clock.setTimer(() => settle({ code: plan.exit.code }), plan.exit.at));
    plan.onOpen?.();
    return {
      pid: 4000 + number,
      ended,
      async end() {
        window.ends += 1;
        window.endedAt = clock.now();
        order.push(`end ${number}`);
        plan.onEnd?.();
        timers.forEach((timer) => clock.clearTimer(timer));
        settle({ code: 1 });
        return plan.end ?? { tree: { code: null, ended: [], skipped: [] }, sweep: null, exit: { code: 1 } };
      },
    };
  };
  return { open, opened };
}

export async function drive(clock, running, { bound = NO_PROGRESS_MS, ...options } = {}) {
  let done = false;
  running.then(() => { done = true; }, () => { done = true; });
  let polls = 0;
  const tick = () => {
    if (clock.pending() > 0) {
      clock.advance(POLL_MS);
      polls += 1;
    }
  };
  const failure = () => `The relay did not finish within ${bound / SECOND} s of real time, after ${polls} polls of its session clock.`;
  await waitFor(() => done, failure, { sleep: () => new Promise((resolve) => { setImmediate(resolve); }), tick, bound, ...options });
  return running;
}

export function pathsOf(projects, id) {
  return { main: pathOf(projects, id, 'main'), agent: (name) => pathOf(projects, id, name) };
}
