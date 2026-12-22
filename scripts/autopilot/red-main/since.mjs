// The merges of main since the last commit found green, named when a baseline is red, and which of them the session made.

import { isGreen } from '../checks/covers.mjs';
import { AUTO_MERGED_LABEL } from '../owner/merge/github.mjs';
import { issueRead } from '../parallel/issues.mjs';
import { run } from '../shell.mjs';

const WINDOW = 50;
const REASON_LIMIT = 300;

const asCommit = (line) => {
  const space = line.indexOf(' ');
  return space === -1 ? { sha: line, subject: '' } : { sha: line.slice(0, space), subject: line.slice(space + 1) };
};

const greenOrNot = (context, sha) => {
  try {
    return isGreen(context, sha);
  } catch {
    return false;
  }
};

/** What came in since main was last green: `{green, merges}` newest first with the red commit first, `more: true` when the history goes past 50, or `unread` when git log was refused. */
export function mergesSince(context, sha) {
  const log = run('git', ['log', '--first-parent', `--max-count=${WINDOW + 1}`, '--format=%H %s', sha], { cwd: context.root });
  if (!log.ok) return { green: null, merges: [], unread: (log.stderr.trim().split('\n')[0] || 'git log failed').slice(0, REASON_LIMIT) };
  const commits = log.stdout.split('\n').filter((line) => line.trim() !== '').map(asCommit);
  const at = commits.findIndex((commit, index) => index > 0 && index < WINDOW && greenOrNot(context, commit.sha));
  if (at !== -1) return { green: commits[at].sha, merges: commits.slice(0, at) };
  return { green: null, merges: commits.slice(0, WINDOW), ...(commits.length > WINDOW ? { more: true } : {}) };
}

const SQUASH_SUBJECT = /\(#([1-9]\d{0,8})\)$/;

/** The pull request the subject of a squash commit names, or null. */
export const pullOfSubject = (subject) => Number(SQUASH_SUBJECT.exec(subject.trim())?.[1] ?? 0) || null;

function labelled(root, pr, label) {
  try {
    return issueRead(root, pr).labels.includes(label);
  } catch {
    return null;
  }
}

/** Each of `merges` with the `pr` its subject names and `auto`: true for a merge by the session, false for the owner's, null when its label cannot be read. */
export const withMerger = (root, merges) => merges.map((merge) => {
  const pr = pullOfSubject(merge.subject);
  return { ...merge, pr, auto: pr === null ? false : labelled(root, pr, AUTO_MERGED_LABEL) };
});
