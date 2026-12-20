import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from '../../support/clock/fake-clock.mjs';

export const MINUTE = 60 * 1000;

export const check = (name, minutes = 30) => ({ name, command: 'node', args: ['--test'], cwd: '.', timeoutMs: minutes * MINUTE });

export const tempFolder = () => mkdtempSync(join(tmpdir(), 'method-lessons-'));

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

export function capture() {
  const lines = { out: [], err: [] };
  return { lines, deps: { out: (text) => lines.out.push(text), err: (text) => lines.err.push(text) } };
}
