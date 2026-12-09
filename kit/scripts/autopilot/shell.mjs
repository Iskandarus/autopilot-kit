// Runs git, gh and the checks; on Windows through the shell, so .cmd launchers resolve; gh goes to the configured repository.
// With `endTree`, a command that runs out of time is ended with its whole process tree.

import { spawnSync } from 'node:child_process';
import { ghEnvironment } from './config/active.mjs';
import { runEndingTree, runEndingTreeAsync } from './process-tree/run.mjs';

const onWindows = process.platform === 'win32';

function spawn(command, args, options) {
  if (options.endTree) return runEndingTree(command, args, options);
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    input: options.input,
    env: options.env,
    encoding: 'utf8',
    shell: onWindows,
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

/** Runs a command on the system whatever runner is in place, for a fake that passes some commands through. */
export const systemRun = (command, args, options = {}) => spawn(command, args, options);

/** Sends every command to `fake` instead of the system, for tests; `null` restores the system. Answers the runner it replaced. */
export function replaceRunner(fake) {
  const replaced = runner;
  runner = fake ?? spawn;
  return replaced;
}

const withEnvironment = (command, options) => (command === 'gh' ? { ...options, env: ghEnvironment(options.env) } : options);

export function run(command, args, options = {}) {
  return runner(command, args, withEnvironment(command, options));
}

/** Runs a command as `run` does but without holding the event loop: a fake in place answers it, else one with `endTree` runs under its supervisor as a child process. */
export async function runAsync(command, args, options = {}) {
  if (runner !== spawn) return runner(command, args, withEnvironment(command, options));
  return options.endTree ? runEndingTreeAsync(command, args, options) : spawn(command, args, withEnvironment(command, options));
}

/** The last line of a command's output, at most 300 characters, for a reason. */
export const lastLine = (result) => (result.stderr || result.stdout).trim().split('\n').at(-1).slice(0, 300);

export function must(command, args, options = {}) {
  const result = run(command, args, options);
  if (!result.ok) {
    const detail = (result.stderr || result.stdout).trim().split('\n').slice(-5).join('\n');
    throw new Error(`${command} ${args.join(' ')} failed:\n${detail}`);
  }
  return result.stdout.trim();
}

export function git(args, cwd) {
  return must('git', args, { cwd });
}

export function gh(args, cwd, input) {
  return must('gh', args, { cwd, input });
}
