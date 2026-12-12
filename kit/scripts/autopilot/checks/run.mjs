// Runs one check into its log: to the limit its history and lessons allow, in a temp folder of its own when it asks for one, its run recorded in both; in step with the caller or as a promise.

import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../config/active.mjs';
import { limitOf } from '../heavy/lessons/apply.mjs';
import { tellCheckRefusal } from '../process-tree/priority.mjs';
import { run, runAsync } from '../shell.mjs';

const MINUTE_MS = 60 * 1000;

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

function begin(check, stores, now) {
  const temp = check.ownTemp ? ownTempFolder() : null;
  const timeoutMs = limitOf(check, stores);
  return { temp, timeoutMs, started: now(), options: { cwd: check.cwd, timeoutMs, endTree: true, priority: config().checks?.priority, ...(temp ? { env: temp.env } : {}) } };
}

export const span = (ms, limitMs) => (limitMs % MINUTE_MS === 0 ? `${Math.floor(ms / MINUTE_MS)} min` : `${Math.floor(ms / 100) / 10} s`);

function outcomeOf(result, timeoutMs, ranMs) {
  if (result.ok) return 'passed';
  if (result.stopped) return 'stopped by a signal';
  if (result.timedOut) return `timed out after ${span(ranMs, timeoutMs)} (limit ${span(timeoutMs, timeoutMs)})`;
  return `failed with ${result.status}`;
}

const outcomeName = (result) => (result.ok ? 'passed' : result.timedOut ? 'timedOut' : 'failed');

/** Logs the run `result` of `check` begun as `begun` and records it unless a signal stopped it; answers whether it failed or timed out, and its row. */
function finish(check, begun, result, log, { history, lessons, now }) {
  const { name, command, args } = check;
  const { timeoutMs, started } = begun;
  if (result.priorityRefused) tellCheckRefusal(result.priorityRefused);
  const leftovers = begun.temp ? begun.temp.close() : [];
  const ranMs = result.durationMs ?? now() - started;
  if (!result.stopped) history?.record(check, { outcome: outcomeName(result), ms: Math.max(0, Math.round(result.timedOut ? timeoutMs : ranMs)), at: new Date(now()).toISOString() });
  const left = leftovers.length > 0 ? `, and left in its temp folder: ${leftovers.join(', ')}` : '';
  appendFileSync(log, `$ ${command} ${args.join(' ')}\n${result.stdout}${result.stderr}\n=> ${name} ${outcomeOf(result, timeoutMs, ranMs)}${left}\n\n`);
  lessons?.record(check, { result, leftovers, limitMs: timeoutMs, stopped: result.stopped === true, what: `${outcomeOf(result, timeoutMs, ranMs)}${left}`, at: now() });
  return {
    failed: !result.ok || leftovers.length > 0,
    timedOut: !result.ok && Boolean(result.timedOut),
    row: { name, command: commandLine({ command, args }), exitCode: result.status ?? null, durationMs: Math.max(0, Math.round(ranMs)), ...(result.timedOut ? { timedOut: true } : {}), ...(leftovers.length > 0 ? { leftovers } : {}) },
  };
}

/** Runs `check` into `log` through `runner` and answers `{ failed, timedOut, row }`. */
export function runOne(check, log, { runner = run, now = Date.now, history = null, lessons = null } = {}) {
  const begun = begin(check, { history, lessons }, now);
  let result;
  try {
    result = runner(check.command, check.args, begun.options);
  } catch (error) {
    begun.temp?.close();
    throw error;
  }
  return finish(check, begun, result, log, { history, lessons, now });
}

const unstarted = (error) => ({ ok: false, status: null, timedOut: false, stdout: '', stderr: `${error.message}\n` });

/** Runs `check` as `runOne` does without holding the event loop; a runner that throws is a failed run with its error in the log, and an abort of `signal` ends the run. */
export async function runOneAsync(check, log, { runner = runAsync, now = Date.now, history = null, lessons = null, signal = null } = {}) {
  const begun = begin(check, { history, lessons }, now);
  let result;
  try {
    result = await runner(check.command, check.args, signal ? { ...begun.options, signal } : begun.options);
  } catch (error) {
    result = unstarted(error);
  }
  if (signal?.aborted && !result.ok) result = { ...result, timedOut: false, stopped: true };
  return finish(check, begun, result, log, { history, lessons, now });
}
