// Runs one check into its log: to the limit its history and lessons allow, in a temp folder of its own when it asks for one, its run written in the history with the place it ran in and recorded in the lessons; in step with the caller or as a promise.

import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../config/active.mjs';
import { limitOf } from '../heavy/lessons/apply.mjs';
import { endedLine } from '../process-tree/names.mjs';
import { tellCheckRefusal } from '../process-tree/priority.mjs';
import { run, runAsync } from '../shell.mjs';

const MINUTE_MS = 60 * 1000;
const HERE_LIMIT = 'the limit of a run on this computer';

export const commandLine = ({ command, args }) => [command, ...args].join(' ');

/** A temp folder for one run: the environment that sends the check's temp files there, and `close()` that removes it and names what was left in it. */
function ownTempFolder() {
  const temp = mkdtempSync(join(tmpdir(), 'autopilot-check-'));
  return {
    env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
    close() {
      const leftovers = readdirSync(temp);
      try {
        rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
      } catch (error) {
        leftovers.push(`${temp} itself, still held (${error.code})`);
      }
      return leftovers;
    },
  };
}

/** The fields of a run line for the `place` a run is made in: its resource and key, none without one. */
const placeOf = (place) => (place?.key ? { resource: place.resource, place: place.key } : {});

function begin(check, stores, now, { capMs = null, place = null, why } = {}) {
  const temp = check.ownTemp ? ownTempFolder() : null;
  const limitMs = limitOf(check, stores);
  const capped = capMs !== null && capMs < limitMs;
  const timeoutMs = capped ? capMs : limitMs;
  const runLine = stores.history?.start(check, placeOf(place), now) ?? null;
  const finish = (fields) => runLine?.finish({ limitMs: timeoutMs, ...fields, ...(place?.short ? { short: true } : {}), why });
  return { temp, timeoutMs, capped, finish, started: now(), options: { cwd: check.cwd, timeoutMs, endTree: true, priority: config().checks.priority, ...(temp ? { env: temp.env } : {}) } };
}

export const span = (ms, limitMs) => (limitMs % MINUTE_MS === 0 ? `${Math.floor(ms / MINUTE_MS)} min` : `${Math.floor(ms / 100) / 10} s`);

function outcomeOf(result, timeoutMs, ranMs) {
  if (result.ok) return 'passed';
  if (result.stopped) return 'stopped by a signal';
  if (result.timedOut) return `timed out after ${span(ranMs, timeoutMs)} (limit ${span(timeoutMs, timeoutMs)})`;
  return `failed with ${result.status}`;
}

const outcomeName = (result) => (result.stopped ? 'stopped' : result.ok ? 'passed' : result.timedOut ? 'timedOut' : 'failed');

/** Logs the run `result` of `check` begun as `begun`, writes its finished line and records its lesson; answers whether it failed or timed out, and its row. */
function finish(check, begun, result, log, { lessons, now }) {
  const { name, command, args } = check;
  const { timeoutMs, started } = begun;
  if (result.priorityRefused) tellCheckRefusal(result.priorityRefused);
  const leftovers = begun.temp ? begun.temp.close() : [];
  const ranMs = result.durationMs ?? now() - started;
  begun.finish({ result: outcomeName(result), exitCode: result.stopped || result.timedOut ? null : (result.status ?? null), ms: Math.max(0, Math.round(ranMs)) });
  const left = leftovers.length > 0 ? `, and left in its temp folder: ${leftovers.join(', ')}` : '';
  const line = endedLine(result.ended);
  const named = line && !result.stderr.includes(line) ? line : '';
  appendFileSync(log, `$ ${command} ${args.join(' ')}\n${result.stdout}${result.stderr}${named}\n=> ${name} ${outcomeOf(result, timeoutMs, ranMs)}${left}\n\n`);
  lessons?.record(check, { result, leftovers, limitMs: timeoutMs, stopped: result.stopped === true, what: `${outcomeOf(result, timeoutMs, ranMs)}${left}`, at: now() });
  return {
    failed: !result.ok || leftovers.length > 0,
    timedOut: !result.ok && Boolean(result.timedOut),
    row: { name, command: commandLine({ command, args }), exitCode: result.status ?? null, durationMs: Math.max(0, Math.round(ranMs)), ...(result.timedOut ? { timedOut: true } : {}), ...(result.ended?.length > 0 ? { ended: result.ended } : {}), ...(leftovers.length > 0 ? { leftovers } : {}) },
  };
}

/** Logs a run ended at the limit `passed` as `{ name, ms }`, which says nothing of the code: its finished line says `overLimit`, no lesson is recorded, and the answer is `overrun`. */
function overrun(check, begun, result, log, now, passed) {
  if (result.priorityRefused) tellCheckRefusal(result.priorityRefused);
  const leftovers = begun.temp ? begun.temp.close() : [];
  const ranMs = result.durationMs ?? now() - begun.started;
  begun.finish({ result: 'overLimit', exitCode: null, limitMs: passed.ms, ms: Math.max(0, Math.round(ranMs)) });
  const left = leftovers.length > 0 ? `, and left in its temp folder: ${leftovers.join(', ')}` : '';
  appendFileSync(log, `$ ${commandLine(check)}\n${result.stdout}${result.stderr}\n=> ${check.name} passed ${passed.name} of ${span(passed.ms, passed.ms)}, no verdict${left}\n\n`);
  return { failed: true, timedOut: false, overrun: true, row: { name: check.name, command: commandLine(check), exitCode: null, durationMs: Math.max(0, Math.round(ranMs)) } };
}

/** Runs `check` into `log` through `runner` and answers `{ failed, timedOut, row }`; `place` is the `{ resource, key, short? }` of the place it runs in. */
export function runOne(check, log, { runner = run, now = Date.now, history = null, lessons = null, place = null } = {}) {
  const begun = begin(check, { history, lessons }, now, { place });
  let result;
  try {
    result = runner(check.command, check.args, begun.options);
  } catch (error) {
    begun.finish({ result: 'failed', exitCode: null, ms: Math.max(0, Math.round(now() - begun.started)) });
    begun.temp?.close();
    throw error;
  }
  return finish(check, begun, result, log, { lessons, now });
}

const unstarted = (error) => ({ ok: false, status: null, timedOut: false, stdout: '', stderr: `${error.message}\n` });

/** Watches a run of `check` begun now for the limit `here`: `over` aborts when the run is to end there, else the log says why it goes on and `place` is claimed for longer; `close()` ends the watch. */
function watchLimit(check, log, here, place) {
  const over = new AbortController();
  const closing = new AbortController();
  const reached = () => {
    if (closing.signal.aborted) return;
    const why = here.staysAs();
    if (why === null) {
      over.abort();
      return;
    }
    place?.lengthen?.(here.minutes);
    appendFileSync(log, `(${check.name} reached ${HERE_LIMIT} of ${span(here.ms, here.ms)}; it runs on here to its own end, as ${why})\n\n`);
  };
  here.sleep(here.ms, closing.signal).then(reached).catch(() => {});
  return { over: over.signal, close: () => closing.abort() };
}

/** Runs `check` as `runOne` does without holding the event loop; a runner that throws is a failed run with its error in the log, and an abort of `signal` ends the run. A run that outlives `capMs` below its limit is ended with its tree and answers `{ overrun: true }`, written as `overLimit` and recorded in no lesson; so is one that reaches the limit `here`, `{ ms, minutes, sleep, staysAs() }`, unless `staysAs()` says then why it goes on to its own end, its place claimed for `minutes` from there; `why` is the reason it was sent here, for its finished line. */
export async function runOneAsync(check, log, { runner = runAsync, now = Date.now, history = null, lessons = null, signal = null, capMs = null, here = null, place = null, why } = {}) {
  const begun = begin(check, { history, lessons }, now, { capMs, place, why });
  const watch = here && here.ms < begun.timeoutMs ? watchLimit(check, log, here, place) : null;
  const ending = [signal, watch?.over].filter(Boolean);
  let result;
  try {
    result = await runner(check.command, check.args, ending.length > 0 ? { ...begun.options, signal: AbortSignal.any(ending) } : begun.options);
  } catch (error) {
    result = unstarted(error);
  } finally {
    watch?.close();
  }
  if (signal?.aborted && !result.ok) result = { ...result, timedOut: false, stopped: true };
  if (begun.capped && result.timedOut && !result.stopped) return overrun(check, begun, result, log, now, { name: 'the short limit', ms: begun.timeoutMs });
  if (watch?.over.aborted && !result.ok && !result.stopped && result.status === null) return overrun(check, begun, result, log, now, { name: HERE_LIMIT, ms: here.ms });
  return finish(check, begun, result, log, { lessons, now });
}
