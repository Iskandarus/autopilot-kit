// The git calls of the kit commands, without a shell, and the refusal that names why the kit changed nothing.

import { spawnSync } from 'node:child_process';

export class Refusal extends Error {
  constructor(causes) {
    super(causes.join('\n'));
    this.causes = causes;
  }
}

export const refuse = (cause) => {
  throw new Refusal([cause]);
};

export function git(args, { cwd, input } = {}) {
  const result = spawnSync('git', args, { cwd, input, maxBuffer: 1 << 30, windowsHide: true });
  return { ok: !result.error && result.status === 0, status: result.status, stdout: result.stdout ?? Buffer.alloc(0), stderr: String(result.stderr ?? '').trim() };
}

export function mustGit(args, options) {
  const result = git(args, options);
  if (!result.ok) throw new Error(`git ${args[0]} failed: ${result.stderr.split('\n').slice(-3).join(' ')}`);
  return result.stdout;
}

export const lines = (buffer, separator = '\n') => String(buffer).split(separator).filter(Boolean);
