import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { STATUS } from '../../parallel/project.mjs';
import { steps } from '../../skill.mjs';
import { isCardWrite } from '../support/board/card-writes.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, FILE, ISSUE, gitIn, originHead, taskRepos, writeBegin } from './support.mjs';

let service;
let github;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress } });
});

afterEach(() => service.close());

const contextOf = (repos) => ({ ...mainFolder(), root: repos.root, service: service.client() });
const withText = (repos) => [String(ISSUE), '--title', 'Push demo', '--body-file', repos.bodyFile];
const ran = (prefix) => github.commands.some((line) => line.startsWith(prefix));

const setups = [
  ['no begin event for the issue', { begun: false }, () => {}, withText, /no begin event/],
  ['a begin event on main', {}, (repos) => writeBegin(repos.root, { issue: ISSUE, branch: 'main', worktree: repos.root }), withText, /begun on main, and push never pushes main/],
  ['the worktree on main', {}, (repos) => writeBegin(repos.root, { issue: ISSUE, branch: BRANCH, worktree: repos.root }), withText, /is on main, not on the task's branch ops\/demo/],
  ['the worktree on another branch', {}, (repos) => gitIn(repos.worktree, 'switch', '-q', '-c', 'ops/other'), withText, /is on ops\/other, not on the task's branch ops\/demo/],
  ['an uncommitted change in the worktree', {}, (repos) => writeFileSync(join(repos.worktree, FILE), 'half done\n'), withText, /uncommitted changes/],
  ['no open pull request and no --title or --body-file', {}, () => {}, () => [String(ISSUE)], /give --title and --body-file/],
];

for (const [name, options, arrange, argsOf, reason] of setups) {
  test(`TC-push-step-05 push refuses and changes nothing with ${name}`, async () => {
    const repos = taskRepos(options);
    arrange(repos);
    const head = gitIn(repos.worktree, 'rev-parse', 'HEAD');

    const result = await steps.push(contextOf(repos), argsOf(repos));

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    for (const prefix of ['git fetch', 'git push', 'gh api --method POST repos/{owner}/{repo}/pulls']) assert.equal(ran(prefix), false, prefix);
    assert.equal(github.commands.some(isCardWrite), false, 'card write');
    assert.equal(gitIn(repos.worktree, 'rev-parse', 'HEAD'), head);
    assert.equal(github.board.get(ISSUE), STATUS.progress);
  });
}

test('TC-push-step-05 push refuses and changes nothing when origin holds a commit of the branch the worktree does not', async () => {
  const repos = taskRepos();
  const context = contextOf(repos);
  await steps.push(context, withText(repos));
  const tree = gitIn(repos.worktree, 'rev-parse', 'HEAD^{tree}');
  const elsewhere = gitIn(repos.root, 'commit-tree', tree, '-p', originHead(repos, BRANCH), '-m', 'Pushed from elsewhere');
  gitIn(repos.root, 'push', '-q', 'origin', `${elsewhere}:refs/heads/${BRANCH}`);
  const head = gitIn(repos.worktree, 'rev-parse', 'HEAD');
  github.board.set(ISSUE, STATUS.progress);
  github.commands.length = 0;

  const result = await steps.push(context, [String(ISSUE)]);

  assert.equal(result.ok, false);
  assert.match(result.reason, /origin\/ops\/demo holds commits the worktree does not/);
  assert.equal(ran('git push'), false);
  assert.equal(github.commands.some(isCardWrite), false);
  assert.equal(gitIn(repos.worktree, 'rev-parse', 'HEAD'), head);
  assert.equal(originHead(repos, BRANCH), elsewhere);
  assert.equal(github.board.get(ISSUE), STATUS.progress);
});

test('TC-push-step-05 push refuses an issue that is not a number and a flag it does not take', async () => {
  const repos = taskRepos();
  const context = contextOf(repos);

  const unnamed = await steps.push(context, ['next']);
  const unknown = await steps.push(context, [String(ISSUE), '--force', 'yes']);

  assert.match(unnamed.reason, /Name the issue by its number/);
  assert.match(unknown.reason, /takes only --title and --body-file/);
  assert.equal(ran('git fetch'), false);
  assert.equal(ran('git push'), false);
});
