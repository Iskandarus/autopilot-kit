// A task begun in a run whose pull request the owner merged on GitHub itself: the service without an event, the fake GitHub with the issue closed, the worktree and the card, and what the cases read of them.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { existsSync } from 'node:fs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { withService } from '../../support/fake-service.mjs';

export const ISSUE = 7012;
export const PR = 7205;
export const OTHER = 7013;
export const TITLE = 'Pause an upload';
export const BRANCH = 'flutter/pause-upload';
export const LIST = `gh api --method GET repos/{owner}/{repo}/pulls -F head=example-owner:${BRANCH} -F state=all -F per_page=100`;
export const PRESSED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };
export const PRESSED_LATE = { ok: false, sha: null, refusal: 'merged', reason: 'Already merged.' };
export const REMOVED_ROW = { issue: ISSUE, title: TITLE };
export const OTHER_ROW = { issue: OTHER, title: 'Resume an upload' };
export const ON_GITHUB = { pr: PR, issue: ISSUE, sha: 'abc1234', pulled: true, ledger: { ok: true, marked: 0 }, onGitHub: true };

export const mergedPull = (fields = {}) => ({ branch: BRANCH, closes: [ISSUE], state: 'MERGED', sha: 'abc1234', head: 'beef205', ...fields });

/** The common start; `begun: false` leaves out the begin, `otherRow` adds the open task 7013 whose row is behind its card. */
export function mergedWorld({ pulls = { [PR]: mergedPull() }, begun = true, otherRow = false } = {}) {
  const journal = [];
  const rows = [{ issue: ISSUE, title: TITLE, status: 'owner' }, ...(otherRow ? [{ ...OTHER_ROW, status: 'progress' }] : [])];
  return withService({ journal, rows }, (service) => assemble(service, journal, { pulls, begun, otherRow }));
}

async function assemble(service, journal, { pulls, begun, otherRow }) {
  const github = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [], title: TITLE }, [OTHER]: { state: 'OPEN', labels: [] } }, pulls });
  const context = { ...mainFolder(), service: service.client() };
  const { events } = await steps.start(context);
  if (begun) await steps.begin(context, [String(ISSUE), BRANCH]);
  const worktree = worktreeFolder(context.root, BRANCH);
  github.board.set(ISSUE, 'Waiting for owner');
  if (otherRow) github.board.set(OTHER, 'Todo');
  github.agents.set(ISSUE, 'flutter');
  service.state.rows[0].status = 'owner';
  github.issues[ISSUE].state = 'CLOSED';
  journal.length = 0;
  github.commands.length = 0;
  const count = (list, line) => list.filter((entry) => entry === line).length;
  return {
    journal,
    events,
    service,
    github,
    context,
    worktree,
    next: (changed = {}) => steps.next({ ...context, ...changed }),
    ask: (question, ...options) => steps.ask(context, [String(ISSUE), question, ...options]),
    card: () => [github.board.get(ISSUE), github.agents.get(ISSUE) ?? null],
    rows: () => service.state.rows.map(({ issue }) => issue),
    pulledMain: () => count(journal, 'git pull'),
    listed: () => count(github.commands, LIST),
    branchDeleted: () => journal.includes(`branch deleted ${BRANCH}`),
    folderStays: () => existsSync(worktree),
    logged: () => readEvents(events).events.filter(({ event }) => event === 'merged').map(({ issue, pr }) => [issue, pr]),
  };
}

/** Puts `change(fake, command, args, options)` before the runner in place until the test `t` ends; the fake answers what it does not. */
export function wrapRunner(t, change) {
  const fake = replaceRunner(null);
  replaceRunner((command, args, options) => change(() => fake(command, args, options), { command, args, options, line: [command, ...args].join(' ') }));
  t.after(() => replaceRunner(fake));
}

export const refusedCommand = (stderr, status = 1) => ({ ok: false, status, timedOut: false, stdout: '', stderr });
