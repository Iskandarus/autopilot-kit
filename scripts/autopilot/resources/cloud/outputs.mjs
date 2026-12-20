// The outputs of `run cloud --out`: refused before the run when they could land outside the repository, taken out of the task's log by the run's mark before anything masks it, and written byte for byte into the worktree after an exit of 0.

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, sep } from 'node:path';

export const MOST_OUTPUTS = 10;
const MOST_BYTES = 1048576;
const ABSOLUTE = /^(?:[A-Za-z]:|[\\/]|~(?:[\\/]|$))/;
const NOT_IN_A_NAME = /[:<>"|?*\x00-\x1f]/;
const NAME_CUT_BY_WINDOWS = /[. ]$/;
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const START = 'start';
const ENTRY = /^(\d+):(data|end|fault):(.*)$/;
const CUT = 'it came back cut';
const FAULTS = {
  missing: 'the run made no such file',
  nofile: 'it is no file',
  large: 'it is larger than the limit of 1 MiB',
  total: 'the outputs together are larger than the limit of 5 MiB',
  unreadable: 'it could not be read in the container',
};

/** True for a segment Windows reads as `.git`, its letter case, trailing dots and spaces and short name aside. */
const isGitName = (segment) => /^(?:\.git|git~\d+)$/i.test(segment.replace(/[. ]+$/, ''));

/** Why `given`, read in the folder `inside` of the root, cannot be an output, or its `path` from the root and the path `from` the run's folder. */
function outputOf(given, inside) {
  const fault = (reason) => ({ fault: `the output ${given} ${reason}` });
  if (ABSOLUTE.test(given)) return fault('is a path of this computer');
  if (NOT_IN_A_NAME.test(given)) return fault('holds a character a file name cannot');
  const segments = inside === '' ? [] : inside.split('/');
  for (const part of given.split(/[\\/]/)) {
    if (part === '..') {
      if (segments.length === 0) return fault('is outside the repository');
      segments.pop();
    } else if (part !== '' && part !== '.') segments.push(part);
  }
  const name = given.split(/[\\/]/).at(-1);
  if (segments.length === 0 || ['', '.', '..'].includes(name)) return fault('names no file');
  if (segments.some(isGitName)) return fault('is inside .git');
  if (segments.some((segment) => NAME_CUT_BY_WINDOWS.test(segment))) return fault('has a name that ends with a dot or a space');
  if (segments.some((segment) => DEVICE.test(segment))) return fault('names a device of Windows');
  const path = segments.join('/');
  return { given, path, from: posix.relative(posix.join('/', inside), posix.join('/', path)) };
}

/** The outputs of the `--out` values `given` for a run in the folder `inside` of the root: `{ outputs }`, or `{ fault }` with the reason the first one is refused. */
export function namedOutputs(given, inside) {
  if (given.length > MOST_OUTPUTS) return { fault: `a run brings back at most ${MOST_OUTPUTS} outputs, not ${given.length}` };
  const outputs = [];
  for (const value of given) {
    const output = outputOf(value, inside);
    if (output.fault) return output;
    if (outputs.some(({ path }) => path.toLowerCase() === output.path.toLowerCase())) return { fault: `the output ${value} is named twice` };
    outputs.push(output);
  }
  return { outputs };
}

/** `lines` of the log parted by `prefix`: the command's own in `kept`, without the empty line the wrapper prints before its start line, the rest of each marked line in `taken`. */
function parted(lines, prefix) {
  const kept = [];
  const taken = [];
  for (const line of lines) {
    const at = line.indexOf(prefix);
    if (at === -1) kept.push(line);
    else {
      const rest = line.slice(at + prefix.length).replace(/\r$/, '');
      if (at > 0) kept.push(line.slice(0, at));
      else if (rest === START && kept.at(-1) === '') kept.pop();
      taken.push(rest);
    }
  }
  return { kept, taken };
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The bytes or the fault of an output from its marked lines, `cut` when they do not add up to the size and sha256 of its end line. */
function readEntry({ chunks, end, fault }) {
  if (fault !== null) return { fault: FAULTS[fault] ?? FAULTS.unreadable };
  if (end === null || !chunks.every((chunk) => BASE64.test(chunk))) return { cut: true };
  const bytes = Buffer.from(chunks.join(''), 'base64');
  if (bytes.length > MOST_BYTES) return { fault: FAULTS.large };
  const [size, hash] = end.split(':');
  return String(bytes.length) === size && sha256(bytes) === hash ? { bytes } : { cut: true };
}

/** The outputs, `count` of them, as the marked lines `taken` hold them; a line of no output asked for is passed over. */
function decoded(taken, count) {
  const entries = Array.from({ length: count }, () => ({ chunks: [], end: null, fault: null }));
  for (const rest of taken) {
    const [, index, kind, value] = ENTRY.exec(rest) ?? [];
    const entry = index === undefined ? undefined : entries[Number(index)];
    if (!entry || entry.end !== null || entry.fault !== null) continue;
    if (kind === 'data') entry.chunks.push(value);
    else entry[kind] = value;
  }
  return entries.map(readEntry);
}

/** What a job takes the lines of `outputs` with: the run's random `mark`, the `paths` from the run's folder, `take(lines)` that keeps the marked lines and answers the others, `complete(log)` and `results()`. */
export function outputCollector(outputs) {
  const mark = randomBytes(16).toString('hex');
  const prefix = `autopilot-output-${mark}:`;
  let taken = [];
  return {
    mark,
    paths: outputs.map(({ from }) => from),
    take(lines) {
      const parts = parted(lines, prefix);
      taken = parts.taken;
      return parts.kept;
    },
    complete: (log) => decoded(parted(log.lines, prefix).taken, outputs.length).every((entry) => !entry.cut),
    results: () => decoded(taken, outputs.length),
  };
}

function isInside(folder, path) {
  const way = relative(folder, path);
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

/** Why the real folder `real` is no place for an output of the repository whose real root is `root` and whose real git folder is `common`, or null. */
function leadsOut({ root, common }, real) {
  if (!isInside(root, real)) return 'its folder leads outside the repository';
  return isInside(common, real) || relative(root, real).split(sep).some(isGitName) ? 'its folder leads into .git' : null;
}

const lstatOf = (path) => {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
};

/** Writes `bytes` at `path` of the worktree at `root` through a temp file and a rename, with the mode of the file it replaces, its folder checked as it is by then, and answers why it could not, or null. */
function writeOutput({ root, common }, path, bytes) {
  try {
    const real = { root: realpathSync.native(root), common: realpathSync.native(common) };
    const target = join(real.root, ...path.split('/'));
    let existing = dirname(target);
    while (!lstatOf(existing)) existing = dirname(existing);
    const before = leadsOut(real, realpathSync.native(existing));
    if (before) return before;
    mkdirSync(dirname(target), { recursive: true });
    const folder = realpathSync.native(dirname(target));
    const after = leadsOut(real, folder);
    if (after) return after;
    const file = join(folder, basename(target));
    const there = lstatOf(file);
    if (there && !there.isFile()) return 'its place in the worktree is no file';
    const temp = join(folder, `.${basename(target)}.${randomUUID().slice(0, 8)}.autopilot-output`);
    try {
      writeFileSync(temp, bytes, { flag: 'wx' });
      if (there && process.platform !== 'win32') chmodSync(temp, there.mode & 0o777);
      renameSync(temp, file);
    } catch (error) {
      rmSync(temp, { force: true });
      throw error;
    }
    return null;
  } catch (error) {
    return `it could not be written (${error.code ?? error.message})`;
  }
}

const bytesOf = (count) => `${count} byte${count === 1 ? '' : 's'}`;

/** Writes each of `outputs` that `results` hold whole into the worktree at `root` of the git folder `common`, unless `holdsName` finds a name of the cloud account in it: `{ lines, missed }`, a line for each output. */
export function bringBack(outputs, results, { root, common, holdsName }) {
  const lines = [];
  let missed = 0;
  outputs.forEach(({ path }, index) => {
    const { bytes, fault, cut } = results[index];
    const reason = fault ?? (cut ? CUT : holdsName(bytes.toString('latin1')) ? 'it holds a name of the cloud account' : writeOutput({ root, common }, path, bytes));
    if (reason) missed += 1;
    lines.push(reason ? `output ${path} not brought back: ${reason}` : `brought back ${path} (${bytesOf(bytes.length)})`);
  });
  return { lines, missed };
}
