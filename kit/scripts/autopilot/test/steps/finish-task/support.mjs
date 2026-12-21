// A task begun in a run whose pull request is merged and whose issue stays open: the service with its row, the fake GitHub with the issue, the card in Todo and the evidence file, and what the cases read of them.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { entryOf, ledgerEntries, seed } from '../../leftovers/marks/support.mjs';

export const ISSUE = 7012;
export const PR = 7205;
export const TITLE = 'Pause an upload';
export const BRANCH = 'flutter/pause-upload';
export const EVIDENCE = 'Proved on the first run: 41 of 41 files moved.';
export const ITEM_WRITE = 'gh api --method PATCH users/example-owner/projectsV2/1/items/507012 --input -';
export const PULLS = `gh api --method GET repos/{owner}/{repo}/pulls -F head=example-owner:${BRANCH} -F state=all -F per_page=100`;
export const ITEMS = 'gh api --method GET users/example-owner/projectsV2/1/items -F q=7012 -F per_page=100';
export const READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;
export const CLOSE = `gh api --method PATCH repos/{owner}/{repo}/issues/${ISSUE} --input -`;
export const TICKED = '## Done when\n\n- [x] AC1: it runs\n- [x] AC2: the first run ends in Done\n';
export const UNTICKED = '## Done when\n\n- [x] AC1: it runs\n- [ ] AC2: the first run ends in Done\n';

export const mergedPull = (fields = {}) => ({ branch: BRANCH, closes: [], state: 'MERGED', sha: 'abc1234', head: 'beef205', ...fields });

/** The common start; `body` is the issue's Done-when, `begun: false` leaves out the begin of the task, `branchCommits` the commits of branches beyond origin/main, `restFailures` the refused REST lines. */
export async function finishWorld({ body = TICKED, pulls = { [PR]: mergedPull() }, begun = true, text = EVIDENCE, branchCommits = {}, restFailures = {} } = {}) {
  const journal = [];
  const service = await fakeService({ journal, rows: [{ issue: ISSUE, title: TITLE, status: 'todo' }] });
  const github = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [], title: TITLE, body } }, pulls, branchCommits, restFailures });
  const context = { ...mainFolder(), service: service.client(), ledgerLock: {} };
  const { events } = await steps.start(context);
  if (begun) await steps.begin(context, [String(ISSUE), BRANCH]);
  github.board.set(ISSUE, 'Todo');
  github.agents.set(ISSUE, 'flutter');
  seed([entryOf('finish-task', { task: ISSUE })]);
  const scratch = join(context.root, '..', 'scratch');
  mkdirSync(scratch, { recursive: true });
  const file = join(scratch, 'evidence.md');
  writeFileSync(file, text);
  const worktree = worktreeFolder(context.root, BRANCH);
  rmSync(worktree, { recursive: true });
  journal.length = 0;
  github.commands.length = 0;
  github.restCalls.length = 0;
  return {
    journal,
    service,
    github,
    context,
    file,
    events,
    worktree,
    edit: (text) => {
      const body = join(scratch, 'body.md');
      writeFileSync(body, text);
      return steps['edit-body'](context, [String(ISSUE), '--body-file', body]);
    },
    finish: (args = [String(ISSUE), '--evidence-file', file]) => steps.finish(context, args),
    comments: () => github.comments.filter((posted) => posted.issue === ISSUE).map(({ body }) => body),
    card: () => [github.board.get(ISSUE), github.agents.get(ISSUE) ?? null],
    rows: () => service.state.rows.map(({ issue }) => issue),
    ledger: () => ledgerEntries().map(({ state }) => state),
    merged: () => readEvents(events).events.filter(({ event }) => event === 'merged').map(({ issue, finish }) => [issue, finish]),
    issueReads: () => github.restCalls.filter(({ line }) => line === READ).length,
    state: () => github.issues[ISSUE].state,
  };
}

/** What a refused call leaves: the issue open with its card, row and ledger as they were, and no comment. */
export function assertUntouched(world, assert) {
  assert.deepEqual(world.comments(), []);
  assert.equal(world.state(), 'OPEN');
  assert.deepEqual(world.card(), ['Todo', 'flutter']);
  assert.deepEqual(world.rows(), [ISSUE]);
  assert.deepEqual(world.ledger(), ['in use']);
  assert.deepEqual(world.merged(), []);
}
