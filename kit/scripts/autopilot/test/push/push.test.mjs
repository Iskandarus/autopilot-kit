import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { STATUS } from '../../parallel/project.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, FILE, ISSUE, advanceMain, gitIn, originHead, taskRepos } from './support.mjs';

let service;
let github;
let repos;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress } });
  repos = taskRepos();
  context = { ...mainFolder(), root: repos.root, service: connect({ url: service.url, token: service.token }) };
});

afterEach(() => service.close());

const firstPush = () => steps.push(context, [String(ISSUE), '--title', 'Push demo', '--body-file', repos.bodyFile]);
const pushes = () => github.commands.filter((line) => line.startsWith('git push'));
const creations = () => github.commands.filter((line) => line.startsWith('gh api --method POST repos/{owner}/{repo}/pulls'));

test('TC-push-step-01 push pushes a new branch with its upstream, opens its pull request and moves the card to In review', async () => {
  const result = await firstPush();

  const pr = result.pr;
  assert.deepEqual(result, { ok: true, pr, url: pullUrl(pr), rebased: false, pushed: true, created: true });
  assert.equal(originHead(repos, BRANCH), gitIn(repos.worktree, 'rev-parse', 'HEAD'));
  assert.equal(gitIn(repos.worktree, 'rev-parse', '--abbrev-ref', `${BRANCH}@{upstream}`), `origin/${BRANCH}`);
  assert.equal(creations().length, 1);
  assert.deepEqual(github.pulls[pr], { branch: BRANCH, base: 'main', title: 'Push demo', body: '## What changed\n\nThe demo.\n' });
  assert.equal(github.board.get(ISSUE), STATUS.review);
  assert.equal(service.state.rows[0].status, 'review');
});

test('TC-push-step-02 push rebases a pushed branch on a moved origin/main and pushes it with a lease, reusing the open pull request', async () => {
  const first = await firstPush();
  const pushedBefore = originHead(repos, BRANCH);
  advanceMain(repos, 'other.txt', 'from main\n');
  github.commands.length = 0;

  const result = await steps.push(context, [String(ISSUE)]);

  assert.deepEqual(result, { ok: true, pr: first.pr, url: first.url, rebased: true, pushed: true, created: false });
  const head = gitIn(repos.worktree, 'rev-parse', 'HEAD');
  assert.equal(originHead(repos, BRANCH), head);
  assert.notEqual(head, pushedBefore);
  assert.equal(gitIn(repos.worktree, 'merge-base', 'origin/main', 'HEAD'), originHead(repos, 'main'));
  assert.deepEqual(pushes(), [`git push --force-with-lease=${BRANCH}:${pushedBefore} origin ${BRANCH}`]);
  assert.deepEqual(creations(), []);
});

test('TC-push-step-03 push run again with nothing new pushes nothing, opens nothing and answers with the same pull request', async () => {
  const first = await firstPush();
  github.commands.length = 0;

  const again = await firstPush();

  assert.deepEqual(again, { ok: true, pr: first.pr, url: first.url, rebased: false, pushed: false, created: false });
  assert.deepEqual(pushes(), []);
  assert.deepEqual(creations(), []);
});

test('TC-push-step-04 push aborts a rebase that conflicts, names the files and leaves the worktree and both branches as they were', async () => {
  await firstPush();
  const local = gitIn(repos.worktree, 'rev-parse', 'HEAD');
  const remote = originHead(repos, BRANCH);
  advanceMain(repos, FILE, 'main line\n');
  github.commands.length = 0;

  const result = await steps.push(context, [String(ISSUE)]);

  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.deepEqual(result.files, [FILE]);
  assert.equal(existsSync(resolve(repos.worktree, gitIn(repos.worktree, 'rev-parse', '--git-path', 'rebase-merge'))), false);
  assert.equal(gitIn(repos.worktree, 'status', '--porcelain'), '');
  assert.equal(gitIn(repos.worktree, 'branch', '--show-current'), BRANCH);
  assert.equal(gitIn(repos.worktree, 'rev-parse', 'HEAD'), local);
  assert.equal(originHead(repos, BRANCH), remote);
  assert.deepEqual(pushes(), []);
  assert.equal(github.commands.some((line) => line.startsWith('gh project item-edit')), false);
});

test('TC-push-step-06 push after the author rebased the pushed branch in a conflict round pushes it with a lease', async () => {
  const first = await firstPush();
  const pushedBefore = originHead(repos, BRANCH);
  advanceMain(repos, FILE, 'main line\n');
  const reported = await steps.push(context, [String(ISSUE)]);
  assert.equal(reported.conflict, true);
  assert.throws(() => gitIn(repos.worktree, 'rebase', 'origin/main'));
  writeFileSync(join(repos.worktree, FILE), 'main line\ntask line\n');
  gitIn(repos.worktree, 'add', FILE);
  gitIn(repos.worktree, '-c', 'core.editor=true', 'rebase', '--continue');
  github.commands.length = 0;

  const result = await steps.push(context, [String(ISSUE)]);

  assert.deepEqual(result, { ok: true, pr: first.pr, url: first.url, rebased: false, pushed: true, created: false });
  assert.equal(originHead(repos, BRANCH), gitIn(repos.worktree, 'rev-parse', 'HEAD'));
  assert.deepEqual(pushes(), [`git push --force-with-lease=${BRANCH}:${pushedBefore} origin ${BRANCH}`]);
});
