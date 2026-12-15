// Records the end of a run `resources run` saw: its run lines in the history, and a lesson when it failed by its method.

import { dirname, join } from 'node:path';
import { kindOf } from '../history/kind.mjs';
import { STOPPED_CODE } from '../lessons/classify.mjs';
import { failedFilesOf, isTestFile, openRed } from '../lessons/red.mjs';

export const SEEN_PREFIX = 'run: ';

/** The check a run of `program` with `args` is recorded under when no catalogue entry names it: its lessons by the whole command line, its history by its kind, told in `cwd` of the repository at `root` or named by `given`. */
export const seenCheck = (program, args = [], { cwd = process.cwd(), root = cwd, given } = {}) => ({ name: `${SEEN_PREFIX}${[program, ...args].join(' ')}`, command: program, args, kind: kindOf({ program, args, cwd, root, given }) });

/** The result a run line gives the end of a run: a stop, the 3 minutes of a short place, a timeout, a pass or a failure. */
export function resultOf({ code, error = null, timedOut = false, stopped = false, short = false }) {
  if (stopped || code === STOPPED_CODE) return 'stopped';
  if (timedOut) return short ? 'overLimit' : 'timedOut';
  return code === 0 && !error ? 'passed' : 'failed';
}

/** The fields of the finished line of a run that ended as `end`. */
export const finishedFields = (end) => {
  const result = resultOf(end);
  return { result, exitCode: ['passed', 'failed'].includes(result) ? (end.code ?? null) : null, ms: Math.max(0, Math.round(end.ms ?? 0)), limitMs: end.limitMs || undefined, short: end.short ? true : undefined };
};

const redStoreOf = (lessons) => (lessons?.file ? openRed(join(dirname(lessons.file), 'red.json')) : null);

const isFullRun = (check) => !(check.args ?? []).some(isTestFile);

/** The function that takes the end of a run `{ code, error, timedOut, stopped, ms, output }`: its run in `history`, then a lesson and its red files; a run a signal stopped or one a short place cut teaches nothing. */
export function recorderOf({ check, history = null, lessons = null, red = redStoreOf(lessons), limitMs = check.timeoutMs, short = false, now = Date.now }) {
  return ({ code, error = null, timedOut = false, stopped = false, ms, output = {} }) => {
    const end = { code, error, timedOut, stopped, ms, limitMs, short };
    const result = resultOf(end);
    history?.record(check, { outcome: result, at: new Date(now()).toISOString(), ...finishedFields(end) });
    if (result === 'stopped' || result === 'overLimit') return;
    const full = isFullRun(check);
    const knownRed = full && red ? red.of(check) : [];
    const ended = timedOut ? `ended after ${Math.round(ms / 60000)} min` : `ended with code ${code ?? 'none'}`;
    const what = knownRed.length > 0 ? `${ended}; known red files: ${knownRed.join(', ')}` : ended;
    lessons?.record(check, { result: { ok: result === 'passed', status: code, timedOut, full, knownRed, stdout: output.stdout ?? '', stderr: output.stderr ?? '', error }, limitMs, what, at: now() });
    if (!red || timedOut) return;
    if (!full) {
      if (result === 'passed') red.passedAlone((check.args ?? []).filter(isTestFile));
    } else if (result === 'passed') red.set(check, []);
    else {
      const failed = failedFilesOf(`${output.stdout ?? ''}\n${output.stderr ?? ''}`);
      if (failed.length > 0) red.set(check, failed);
    }
  };
}

/** The hooks of one run of `resources run` on the clock `now`: `lines` writes its started line once its place is let in and its finished line as it ends, `onEnd` its lesson and red files. */
export function runHooks({ check, history = null, lessons = null, limitMs = check.timeoutMs, short = false, now = Date.now, fields = {} }) {
  let run = null;
  return {
    lines: {
      started: (held) => {
        run = history?.start(check, { ...fields, holder: held.holder, agent: held.agent, project: held.project, resource: held.resource, place: held.key }, now) ?? null;
      },
      finished: (end) => run?.finish(finishedFields(end)),
    },
    onEnd: recorderOf({ check, history: null, lessons, limitMs, short, now }),
  };
}
