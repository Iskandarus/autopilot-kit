import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from '../../support/clock/fake-clock.mjs';

export const MINUTE = 60 * 1000;

export const entry = (outcome, minutes, at = '2026-12-08T00:00:00.000Z') => ({ outcome, ms: minutes * MINUTE, at });

/** Writes one run of `check` into `history` as the product writes it, ended at `at` after `ms` with `outcome`; true when both its lines were written. */
export function recordRun(history, check, { outcome, ms, at }) {
  const run = history.start(check, {}, () => Date.parse(at));
  return run.written && run.finish({ result: outcome, ms });
}

export const check = (name, minutes = 30, command = 'node', args = ['--test']) => ({ name, command, args, cwd: '.', timeoutMs: minutes * MINUTE });

export const tempFolder = () => mkdtempSync(join(tmpdir(), 'run-history-'));

export function fakeRunner(answers) {
  const calls = [];
  const runner = (command, args, options) => {
    const { env, ...kept } = options;
    calls.push({ command, args, ...kept });
    return { stdout: '', stderr: '', ...answers[calls.length - 1] };
  };
  return { runner, calls };
}

export const fixedNow = () => {
  const clock = fakeClock();
  return () => 1796688000000 + clock.now();
};
