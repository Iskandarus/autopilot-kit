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

const LINES_TOLD = 3;
const isError = (line) => /^(?:fatal|error):/.test(line);

/** What a failed call says in up to three lines of git: its last errors, then what stands beside them, or the last lines when none is an error. */
export function gitFailure(args, { stderr }) {
  const said = stderr.split('\n');
  const errors = said.filter(isError).slice(-LINES_TOLD);
  const others = said.filter((line) => line && !isError(line));
  const told = errors.length > 0 ? [...errors, ...others].slice(0, LINES_TOLD) : said.slice(-LINES_TOLD);
  return `git ${args[0]} failed: ${told.join(' ')}`;
}

export function mustGit(args, options) {
  const result = git(args, options);
  if (!result.ok) throw new Error(gitFailure(args, result));
  return result.stdout;
}

const OBJECT = /^[0-9a-f]+ ([a-z]+) (\d+)$/;

/** The blobs in the answer of `git cat-file --batch`, one per name asked, null where git holds no blob. */
export function batchedBlobs(stdout) {
  const blobs = [];
  for (let at = 0; at < stdout.length; ) {
    const end = stdout.indexOf(0x0a, at);
    const [, type, size] = OBJECT.exec(String(stdout.subarray(at, end))) ?? [];
    const start = end + 1;
    const content = type ? stdout.subarray(start, start + Number(size)) : null;
    blobs.push(type === 'blob' ? content : null);
    at = content ? start + content.length + 1 : start;
  }
  return blobs;
}

export const lines = (buffer, separator = '\n') => String(buffer).split(separator).filter(Boolean);
