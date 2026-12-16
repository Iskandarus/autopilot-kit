// The git calls of the kit commands, without a shell, and the refusal that names why the kit changed nothing.

import { spawnSync } from 'node:child_process';

/** A refusal with its causes for people and, in step with them, the codes a caller reads; `code` is the first. */
export class Refusal extends Error {
  constructor(causes, codes = []) {
    super(causes.join('\n'));
    this.causes = causes;
    this.codes = codes;
    this.code = codes[0];
  }
}

export const refuse = (cause, code) => {
  throw new Refusal([cause], code === undefined ? [] : [code]);
};

export function git(args, { cwd, input } = {}) {
  const result = spawnSync('git', args, { cwd, input, maxBuffer: 1 << 30, windowsHide: true });
  return { ok: !result.error && result.status === 0, status: result.status, stdout: result.stdout ?? Buffer.alloc(0), stderr: String(result.stderr ?? '').trim() };
}

export const gitFailure = (args, result) => `git ${args[0]} failed: ${result.stderr.split('\n').slice(-3).join(' ')}`;

export function mustGit(args, options) {
  const result = git(args, options);
  if (!result.ok) throw new Error(gitFailure(args, result));
  return result.stdout;
}

export const lines = (buffer, separator = '\n') => String(buffer).split(separator).filter(Boolean);
