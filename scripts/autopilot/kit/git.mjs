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

const OBJECT = /^([0-9a-f]+) ([a-z]+) (\d+)$/;

/** The objects in the answer of `git cat-file --batch` as `{id, type, content}`, one per name asked, null where git holds none. */
export function batchedObjects(stdout) {
  const objects = [];
  for (let at = 0; at < stdout.length; ) {
    const end = stdout.indexOf(0x0a, at);
    const [, id, type, size] = OBJECT.exec(String(stdout.subarray(at, end))) ?? [];
    const start = end + 1;
    const content = type ? stdout.subarray(start, start + Number(size)) : null;
    objects.push(content && { id, type, content });
    at = content ? start + content.length + 1 : start;
  }
  return objects;
}

/** The content of a blob of `batchedObjects`, null for anything else. */
export const blobContent = (object) => (object?.type === 'blob' ? object.content : null);

/** The mode of each name, its bytes as latin1, in a tree of `batchedObjects`; none for anything else and for a tree that cannot be read to its end. */
export function modesIn(object) {
  const modes = new Map();
  if (object?.type !== 'tree') return modes;
  const { id, content } = object;
  for (let at = 0; at < content.length; ) {
    const space = content.indexOf(0x20, at);
    const end = content.indexOf(0, at);
    const next = end + 1 + id.length / 2;
    if (space < 0 || end < space || next > content.length) return new Map();
    const name = content.toString('latin1', space + 1, end);
    if (!modes.has(name)) modes.set(name, content.toString('latin1', at, space));
    at = next;
  }
  return modes;
}

export const lines = (buffer, separator = '\n') => String(buffer).split(separator).filter(Boolean);
