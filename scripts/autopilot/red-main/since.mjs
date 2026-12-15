// The merges of main since the last commit found green, named when a baseline is red.

import { isGreen } from '../checks/covers.mjs';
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
