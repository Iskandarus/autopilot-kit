// Runs git, gh and the checks with their arguments unchanged and no shell option, as process-tree/start.mjs plans it; gh goes to the configured repository.
// With `endTree`, a command that runs out of time is ended with its whole process tree.

import { spawnSync } from 'node:child_process';
import { ghEnvironment } from './config/active.mjs';
import { spentNote } from './gh-burst/probe.mjs';
import { isBurstRefusal, isRepeatable } from './gh-burst/refusal.mjs';
import { runEndingTree, runEndingTreeAsync } from './process-tree/run.mjs';
import { startPlan } from './process-tree/start.mjs';

function spawn(command, args, options) {
  if (options.endTree) return runEndingTree(command, args, options);
  const plan = startPlan(command, args, { env: options.env, cwd: options.cwd });
  if (plan.refused) return { ok: false, status: null, timedOut: false, stdout: '', stderr: `${plan.refused}\n` };
  const result = spawnSync(plan.file, plan.args, {
    ...plan.options,
    cwd: options.cwd,
    input: options.input,
    env: options.env,
    encoding: options.encoding ?? 'utf8',
    timeout: options.timeoutMs,
    maxBuffer: 1 << 28,
    windowsHide: true,
  });
  return {
    ok: !result.error && result.status === 0,
    status: result.status,
    timedOut: result.error?.code === 'ETIMEDOUT',
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

let runner = spawn;
let pauseOverride = null;
let exhausted = false;

export const TRIES = 3;
export const PAUSES_MS = [60_000, 120_000];

const noWait = () => {};
const waitHere = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const waitLater = (ms) => new Promise((done) => setTimeout(done, ms));

function pauseFunction(later) {
  if (pauseOverride) return pauseOverride;
  if (runner !== spawn) return noWait;
  return later ? waitLater : waitHere;
}

/** Sends every pause of a retried gh call to `fake(ms)` instead of waiting, for tests; `null` restores the real wait. Answers the one it replaced. */
export function replacePause(fake) {
  const replaced = pauseOverride;
  pauseOverride = fake ?? null;
  exhausted = false;
  return replaced;
}

/** Runs a command on the system whatever runner is in place, for a fake that passes some commands through. */
export const systemRun = (command, args, options = {}) => spawn(command, args, options);

/** Sends every command to `fake` instead of the system, for tests; `null` restores the system. Answers the runner it replaced. */
export function replaceRunner(fake) {
  const replaced = runner;
  runner = fake ?? spawn;
  exhausted = false;
  return replaced;
}

const wrappers = [];

/** Wraps the command runner as `wrapper(next, command, args, options)`, the first wrapper added outermost; answers `unwrap()`, which removes only this wrapper and is safe to call twice. Supported for tools built on the kit. */
export function wrapRunner(wrapper) {
  const entry = { wrapper };
  wrappers.push(entry);
  return () => {
    const at = wrappers.indexOf(entry);
    if (at >= 0) wrappers.splice(at, 1);
  };
}

const wrapped = (base) => wrappers.reduceRight((next, { wrapper }) => (c, a, o) => wrapper(next, c, a, o), base);

const withEnvironment = (command, options) => (command === 'gh' ? { ...options, env: ghEnvironment(options.env) } : options);

const retries = (command, args, options, result, tries) =>
  command === 'gh' && !options.once && !exhausted && tries < TRIES && isBurstRefusal(result) && isRepeatable(args, options.input);

function finished(command, result, tries) {
  if (command !== 'gh' || tries < TRIES || !isBurstRefusal(result)) return result;
  exhausted = true;
  return { ...result, tried: TRIES, stderr: `${(result.stderr || result.stdout).trimEnd()} (tried ${TRIES} times)` };
}

export function run(command, args, options = {}) {
  let result = wrapped(runner)(command, args, withEnvironment(command, options));
  let tries = 1;
  while (retries(command, args, options, result, tries)) {
    pauseFunction(false)(PAUSES_MS[tries - 1]);
    result = wrapped(runner)(command, args, withEnvironment(command, options));
    tries += 1;
  }
  return finished(command, result, tries);
}

async function runOnceAsync(command, args, options) {
  const base = (c, a, o) => (runner !== spawn ? runner(c, a, o) : o.endTree ? runEndingTreeAsync(c, a, o) : spawn(c, a, o));
  return wrapped(base)(command, args, withEnvironment(command, options));
}

/** Runs a command as `run` does but without holding the event loop: a fake in place answers it, else one with `endTree` runs under its supervisor as a child process. */
export async function runAsync(command, args, options = {}) {
  let result = await runOnceAsync(command, args, options);
  let tries = 1;
  while (retries(command, args, options, result, tries)) {
    await pauseFunction(true)(PAUSES_MS[tries - 1]);
    result = await runOnceAsync(command, args, options);
    tries += 1;
  }
  return finished(command, result, tries);
}

/** The last line of a command's output, at most 300 characters, for a reason. */
export const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1).slice(0, 300);

export function must(command, args, options = {}) {
  const result = run(command, args, options);
  if (!result.ok) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-5).join('\n');
    const tried = result.tried ? ` (tried ${result.tried} times)` : '';
    const message = `${command} ${args.join(' ')} failed${tried}:\n${detail}`;
    const note = spentNote(run, command, args, options, result, Date.now());
    throw new Error(note ? `${note} ${message.replace(/\s*\n\s*/g, ' ')}` : message);
  }
  return result.stdout.trim();
}

export function git(args, cwd) {
  return must('git', args, { cwd });
}

export function gh(args, cwd, input) {
  return must('gh', args, { cwd, input });
}
