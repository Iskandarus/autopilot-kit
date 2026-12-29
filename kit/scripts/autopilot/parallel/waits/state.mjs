// What the waits of an issue say now: its lines while its body is not held, and the state of one of them, `done`, `open`, `cancelled` or `unknown`.

import { isBurstRefusal } from '../../gh-burst/refusal.mjs';
import { readArgs } from '../../gh-rest/rest.mjs';
import { authorJudge } from '../../issues/authors.mjs';
import { holdOf } from '../../issues/release.mjs';
import { lastLine, run } from '../../shell.mjs';
import { waitsOf } from './lines.mjs';

const READ_TIMEOUT_MS = 30_000;
const CLOSED_STATES = { completed: 'done', not_planned: 'cancelled', duplicate: 'cancelled' };
const SERVER_ERROR = /\(HTTP 5\d\d\)/;
const LOST_CONNECTION = /error connecting to |dial tcp|TLS handshake timeout/i;

/** The waits of the issue `{body, author, association, labels}`, none when its body is held. */
export function waitsIn(root, number, issue, judge = authorJudge(root)) {
  const waits = waitsOf(issue.body);
  return waits.length === 0 || holdOf(root, judge, number, issue).held ? [] : waits;
}

const unread = (why, retry = false) => ({ state: 'unknown', why, ...(retry ? { retry } : {}) });

/** True when a failed gh call may succeed when made again later: a burst refusal, an error of GitHub's server or a lost connection. */
export const mayPass = (result) => isBurstRefusal(result) || SERVER_ERROR.test(result.stderr) || LOST_CONNECTION.test(result.stderr);

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function issueState(root, { owner, repo, number }) {
  const found = run('gh', readArgs(`repos/${owner}/${repo}/issues/${number}`), { cwd: root, once: true, timeoutMs: READ_TIMEOUT_MS });
  if (found.timedOut) return unread('GitHub did not answer in time', true);
  if (!found.ok) return unread(lastLine(found), mayPass(found));
  const issue = parsed(found.stdout);
  if (!issue) return unread('GitHub answered no readable JSON', true);
  if (issue.pull_request) return unread('it is a pull request');
  return { state: issue.state === 'open' ? 'open' : CLOSED_STATES[issue.state_reason] ?? 'unknown' };
}

/** `{state}` of one wait at `now`, the issue of a `by` wait read with one try; `why` says what kept it from being read as a GitHub issue, `retry` that a later read may answer. */
export function readState(root, wait, now) {
  if (wait.kind === 'until') return { state: wait.time === null ? 'unknown' : wait.time <= now ? 'done' : 'open' };
  return wait.issue ? issueState(root, wait.issue) : unread('it is no address of a GitHub issue');
}
