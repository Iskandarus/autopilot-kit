// What the waits of an issue say now: its lines while its body is not held, and the state of one of them, `done`, `open`, `cancelled` or `unknown`.

import { isBurstRefusal } from '../../gh-burst/refusal.mjs';
import { readArgs } from '../../gh-rest/rest.mjs';
import { authorJudge } from '../../issues/authors.mjs';
import { holdOf } from '../../issues/release.mjs';
import { lastLine, run } from '../../shell.mjs';
import { nameOf, waitsOf } from './lines.mjs';

const READ_TIMEOUT_MS = 30_000;
const CLOSED_STATES = { completed: 'done', not_planned: 'cancelled', duplicate: 'cancelled' };
const SERVER_ERROR = /\(HTTP 5\d\d\)/;
const LOST_CONNECTION = /error connecting to |dial tcp|TLS handshake timeout/i;

/** The waits of the issue `{body, author, association, labels, edit}`, none when its body is held; `edit` is read when it is needed and not given. */
export function waitsIn(root, number, issue, judge = authorJudge(root)) {
  const waits = waitsOf(issue.body);
  return waits.length === 0 || holdOf(root, judge, number, issue, issue.edit).held ? [] : waits;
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

/** The state of an issue GitHub answered. */
function stateOf(issue) {
  if (issue.pull_request) return unread('it is a pull request');
  const state = String(issue.state).toLowerCase();
  if (state === 'open') return { state };
  return state === 'closed' ? { state: CLOSED_STATES[issue.state_reason] ?? 'unknown' } : unread('it is neither open nor closed');
}

function issueState(root, { owner, repo, number }) {
  const found = run('gh', readArgs(`repos/${owner}/${repo}/issues/${number}`), { cwd: root, once: true, timeoutMs: READ_TIMEOUT_MS });
  if (found.timedOut) return unread('GitHub did not answer in time', true);
  if (!found.ok) return unread(lastLine(found), mayPass(found));
  const issue = parsed(found.stdout);
  return issue ? stateOf(issue) : unread('GitHub answered no readable JSON', true);
}

/** `{state}` of one wait at `now`, the issue of a `by` wait read with one try; `why` says what kept it from being read as a GitHub issue, `retry` that a later read may answer. */
export function readState(root, wait, now) {
  if (wait.kind === 'until') return { state: wait.time === null ? 'unknown' : wait.time <= now ? 'done' : 'open' };
  return wait.issue ? issueState(root, wait.issue) : unread('it is no address of a GitHub issue');
}

function shownOf(wait, name, { state, why }) {
  if (wait.kind === 'until') return { until: name, state };
  return { link: name, state, ...(state === 'unknown' ? { reason: why ?? 'it is closed with no reason that says whether it was done' } : {}) };
}

/** `{link, state, reason?}` of an issue GitHub answered, as a wait for it is shown. */
export const shownIssue = (link, issue) => shownOf({ kind: 'by' }, link, stateOf(issue));

/** The reader of the waits of a task at `now`, each once as `{link, state, reason?}` or `{until, state}`, from the issues `issueOf` answers; a link is asked once however many tasks name it. */
export function waitsReader(root, issueOf, now) {
  const judge = authorJudge(root);
  const states = new Map();
  const tasks = new Map();
  const shown = (wait) => {
    const name = nameOf(wait);
    const key = `${wait.kind} ${name.toLowerCase()}`;
    if (!states.has(key)) states.set(key, readState(root, wait, now));
    return [key, shownOf(wait, name, states.get(key))];
  };
  return (number) => {
    if (tasks.has(number)) return tasks.get(number);
    const issue = issueOf(number);
    const waits = issue ? [...new Map(waitsIn(root, number, issue, judge).map(shown)).values()] : [];
    tasks.set(number, waits);
    return waits;
  };
}
