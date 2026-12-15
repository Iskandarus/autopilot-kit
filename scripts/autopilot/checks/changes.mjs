// Which files of a folder git would commit differently from HEAD, how a line names them, and the line a gate writes about them.

import { appendFileSync } from 'node:fs';
import { run } from '../shell.mjs';

const SHOWN = 5;
const EDITED = ' M ';

const recordsOf = (result) => result.stdout.split('\0').filter(Boolean);

/** The paths of the folder's changes in git's order, or null when git cannot say: an edited file counts only when its content, mode or submodule differs, so a rewrite with other line ends alone does not. */
export function changedFiles(folder) {
  const status = run('git', ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=normal'], { cwd: folder });
  if (!status.ok) return null;
  const records = recordsOf(status);
  if (!records.some((record) => record.startsWith(EDITED))) return records.map((record) => record.slice(3));
  const diff = run('git', ['-c', 'diff.autoRefreshIndex=true', '-c', 'diff.relative=false', 'diff', '--name-only', '-z'], { cwd: folder });
  const differing = diff.ok ? new Set(recordsOf(diff)) : null;
  return records.filter((record) => !record.startsWith(EDITED) || differing === null || differing.has(record.slice(3))).map((record) => record.slice(3));
}

/** The first five of `files` joined by commas, then ` and N more`. */
export function namedFiles(files) {
  const more = files.length - SHOWN;
  return `${files.slice(0, SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** Why the worktree is not the pull request head's, as the middle of a line: the changed files, or that git could not say, or the tree. */
export function becauseOf(files) {
  if (files === null) return 'git could not read the changes of the worktree';
  return files.length > 0 ? `the worktree has changes: ${namedFiles(files)}` : "the tree of the worktree is not the pull request head's";
}

/** Writes `line` into the gate's `log`, followed by an empty line, and to standard error. */
export function tellGate(log, line) {
  appendFileSync(log, `${line}\n\n`);
  process.stderr.write(`${line}\n`);
}
