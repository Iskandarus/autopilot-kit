import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { mainFolderTask, setMainFolderTask } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { cardWrites } from '../support/board/card-writes.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { commitIn, gitIn, testerRepos } from '../testing/support.mjs';
import { BRANCH, ISSUE, PR, contextOf, serviceWithRow } from './support.mjs';

const MOVES_THE_FOLDER = /^git (switch|pull|branch -D)/;

let service;

afterEach(() => service.close());

async function arrange({ pull, ...options } = {}) {
  service = await serviceWithRow('owner');
  const pulls = pull ? { [PR]: { branch: BRANCH, closes: [ISSUE], ...pull } } : {};
  const github = fakeGitHub({ branch: BRANCH, issues: { [ISSUE]: { state: 'CLOSED', labels: [] } }, pulls, ...options });
  const context = contextOf(service);
  setMainFolderTask(context.stateDir, { issue: ISSUE, branch: BRANCH });
  return { github, context };
}

const doneHere = (context) => steps['done-here'](context);

for (const differs of [true, false]) {
  test(`TC-solo-main-folder-05 done-here brings the main folder back to main, deletes the branch and removes the closed issue's row, ${differs ? 'with' : 'without'} flutter pub get`, async () => {
    const { github, context } = await arrange({ pull: { state: 'MERGED' }, failing: differs ? ['git diff --quiet'] : [] });

    const result = await doneHere(context);

    assert.equal(result.ok, true);
    assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), ['git switch main', 'git pull --ff-only', `git branch -D ${BRANCH}`]);
    assert.equal(github.commands.includes('flutter pub get'), differs);
    assert.deepEqual({ issue: result.issue, pr: result.pr, row: result.row }, { issue: ISSUE, pr: PR, row: 'removed' });
    assert.deepEqual(service.state.rows, []);
    assert.equal(mainFolderTask(context.stateDir), null);
    assert.equal((await steps.start(context)).reason, undefined);
  });
}

const refusals = [
  { name: 'its pull request is open', pull: { state: 'OPEN' }, reason: new RegExp(`pull request #${PR} of ${BRANCH} is still open`) },
  { name: 'the tree has uncommitted changes', pull: { state: 'MERGED' }, options: { dirty: true }, reason: /ops\/demo-here has uncommitted changes/ },
  { name: 'the branch has no pull request', reason: /ops\/demo-here has no pull request/ },
  { name: 'the local branch holds a commit its pull request does not', pull: { state: 'MERGED' }, options: { failing: [`git merge-base --is-ancestor refs/heads/${BRANCH}`] }, reason: new RegExp(`${BRANCH} holds commits that pull request #${PR} does not`) },
];

for (const { name, pull, options, reason } of refusals) {
  test(`TC-solo-main-folder-06 done-here refuses when ${name}, and switches and deletes nothing`, async () => {
    const { github, context } = await arrange({ pull, ...options });

    const result = await doneHere(context);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
    assert.deepEqual(mainFolderTask(context.stateDir), { issue: ISSUE, branch: BRANCH });
  });
}

const TAGGED_PR = 7205;

/** The main folder of real repositories on the branch, whose pull request is merged and whose head a tag of the same name holds. */
async function arrangeTagged() {
  service = await serviceWithRow('owner');
  const { root } = testerRepos([]);
  appendFileSync(join(root, '.git', 'info', 'exclude'), '.autopilot/\n');
  gitIn(root, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
  gitIn(root, 'switch', '-q', '-c', BRANCH);
  const head = commitIn(root, 'docs/demo.md', 'demo\n');
  gitIn(root, 'push', '-q', 'origin', `${head}:refs/heads/main`);
  gitIn(root, 'tag', BRANCH, head);
  const pulls = { [TAGGED_PR]: { branch: BRANCH, closes: [ISSUE], state: 'MERGED', sha: head, head } };
  const github = fakeGitHub({ realGit: true, issues: { [ISSUE]: { state: 'CLOSED', labels: [] } }, pulls });
  const context = contextOf(service, { root, stateDir: join(root, '.autopilot') });
  setMainFolderTask(context.stateDir, { issue: ISSUE, branch: BRANCH });
  return { github, context, root, head };
}

test('TC-worktree-reads-fixed-04 done-here refuses a commit made after the merge when a tag named as the branch is on the merged head', async () => {
  const { github, context, root } = await arrangeTagged();
  const later = commitIn(root, 'docs/later.md', 'later\n');

  const result = await doneHere(context);

  assert.deepEqual(result, { ok: false, reason: `Not brought back: ${BRANCH} holds commits that pull request #${TAGGED_PR} does not. Push them to a branch of their own, or drop them, first.` });
  assert.deepEqual([gitIn(root, 'branch', '--show-current'), gitIn(root, 'rev-parse', 'HEAD')], [BRANCH, later]);
  assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
});

test('TC-worktree-reads-fixed-04 done-here brings the main folder back when the branch holds nothing after the tag', async () => {
  const { context, root, head } = await arrangeTagged();

  const result = await doneHere(context);

  assert.deepEqual([result.ok, result.pr, result.deleted], [true, TAGGED_PR, true]);
  assert.deepEqual([gitIn(root, 'branch', '--show-current'), gitIn(root, 'rev-parse', 'HEAD')], ['main', head]);
  assert.equal(gitIn(root, 'for-each-ref', '--format=%(refname)', 'refs/heads'), 'refs/heads/main');
});

const boardWrites = (github) => cardWrites(github.commands);

test('TC-solo-no-bot-04 done-here after the merge on GitHub moves the card from Waiting for owner to Done, clears the Agent and removes the row', async () => {
  const { github, context } = await arrange({ pull: { state: 'MERGED' }, board: { [ISSUE]: 'Waiting for owner' }, agents: { [ISSUE]: 'ops' } });

  const result = await doneHere(context);

  assert.equal(result.ok, true);
  assert.deepEqual({ card: result.card, row: result.row }, { card: 'moved', row: 'removed' });
  assert.equal(github.board.get(ISSUE), 'Done');
  assert.equal(github.agents.has(ISSUE), false);
  assert.deepEqual(service.state.rows, []);
  assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), ['git switch main', 'git pull --ff-only', `git branch -D ${BRANCH}`]);
});

const untouched = [
  { name: 'the card is already in Done', board: 'Done', state: 'CLOSED', card: 'done', row: 'removed', rows: 0 },
  { name: 'the issue is still open after a merge that took only part of it', board: 'Waiting for owner', state: 'OPEN', card: 'kept', row: 'kept', rows: 1 },
];

for (const { name, board, state, card, row, rows } of untouched) {
  test(`TC-solo-no-bot-05 done-here writes no board status when ${name}`, async () => {
    const { github, context } = await arrange({ pull: { state: 'MERGED' }, board: { [ISSUE]: board }, issues: { [ISSUE]: { state, labels: [] } } });

    const result = await doneHere(context);

    assert.equal(result.ok, true);
    assert.deepEqual({ card: result.card, row: result.row }, { card, row });
    assert.deepEqual(boardWrites(github), []);
    assert.equal(github.board.get(ISSUE), board);
    assert.equal(service.state.rows.length, rows);
  });
}

test('TC-solo-no-bot-06 done-here keeps the card when the pull request was closed without a merge, even with its issue closed', async () => {
  const { github, context } = await arrange({ pull: { state: 'CLOSED' }, board: { [ISSUE]: 'Waiting for owner' } });

  const result = await doneHere(context);

  assert.equal(result.ok, true);
  assert.equal(result.card, 'kept');
  assert.match(result.cardReason, new RegExp(`pull request #${PR} was closed without a merge`, 'i'));
  assert.deepEqual(boardWrites(github), []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
});
