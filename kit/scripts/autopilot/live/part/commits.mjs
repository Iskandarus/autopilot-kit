// The git reads of the measurement: only log, rev-parse, diff-tree, ls-tree and cat-file, so nothing is checked out or written.

import { spawnSync } from 'node:child_process';

const BUFFER = 1024 * 1024 * 1024;

export class GitRefusal extends Error {}

function git(repo, args, input) {
  const result = spawnSync('git', args, { cwd: repo, input, maxBuffer: BUFFER });
  if (result.error || result.status !== 0) throw new GitRefusal(`git ${args[0]} failed${result.error ? `: ${result.error.message}` : ''}.`);
  return result.stdout;
}

export const knowsCommit = (repo, ref) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: repo }).status === 0;

/** The newest first-parent commits of the ref that have a parent, as `{sha, parent}`. */
export function recentCommits(repo, ref, count) {
  const lines = git(repo, ['log', '--first-parent', '-n', String(count), '--format=%H %P', ref]).toString().split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.map((line) => line.split(' ')).filter((fields) => fields.length > 1).map(([sha, parent]) => ({ sha, parent }));
}

export function changedPaths(repo, parent, sha) {
  return git(repo, ['diff-tree', '-r', '--name-only', '--no-renames', '-z', '--no-commit-id', parent, sha]).toString().split('\0').filter(Boolean);
}

/** The files of a commit as a map from path to blob. */
export function treeFiles(repo, sha) {
  const files = new Map();
  for (const entry of git(repo, ['ls-tree', '-r', '-z', sha]).toString().split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab > 0) files.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2]);
  }
  return files;
}

/** The texts of the blobs as a map from blob to text. */
export function readBlobs(repo, blobs) {
  const texts = new Map();
  if (blobs.length === 0) return texts;
  const out = git(repo, ['cat-file', '--batch'], `${blobs.join('\n')}\n`);
  let offset = 0;
  for (const blob of blobs) {
    const end = out.indexOf(10, offset);
    const [, type, size] = out.subarray(offset, end).toString().split(' ');
    if (type === 'missing') {
      offset = end + 1;
      continue;
    }
    texts.set(blob, out.subarray(end + 1, end + 1 + Number(size)).toString());
    offset = end + 2 + Number(size);
  }
  return texts;
}
