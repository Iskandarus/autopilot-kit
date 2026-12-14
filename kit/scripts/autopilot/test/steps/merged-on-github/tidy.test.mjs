import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { readCarried } from '../../../service/state/carried.mjs';
import { markChecked, markPosted, openState, setHandedOverFrom } from '../../../service/state.mjs';
import { entryOf, ledgerEntries, seed } from '../../leftovers/marks/support.mjs';
import { BRANCH, ISSUE, ON_GITHUB, PR, mergedWorld, refusedCommand, wrapRunner } from './support.mjs';

const CONTAINED = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
const FETCH = `git fetch origin refs/pull/${PR}/head`;
const KEPT = `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.`;
const MARKED = { ...ON_GITHUB, ledger: { ok: true, marked: 1 } };

let world;

beforeEach(async () => {
  world = await mergedWorld();
  seed([entryOf('task', { task: ISSUE })]);
});

afterEach(async () => {
  seed([]);
  await world.service.close();
});

function assertClosed() {
  assert.deepEqual(world.card(), ['Done', null]);
  assert.deepEqual(world.rows(), []);
  assert.deepEqual(ledgerEntries().map(({ state }) => state), ['left']);
  assert.deepEqual(world.logged(), [[ISSUE, PR]]);
}

function assertFoldersGone() {
  assert.equal(world.folderStays(), false);
  assert.equal(world.branchDeleted(), true);
}

for (const { name, dirty } of [{ name: 'pulls main', dirty: false }, { name: 'leaves a main folder with uncommitted changes as it is', dirty: true }]) {
  test(`TC-merged-on-github-01 a merge made on GitHub ends its task as a Merge in the bot does and ${name}`, async () => {
    world.github.dirtyIn[resolve(world.context.root)] = dirty;

    const result = await world.next();

    assert.deepEqual(result.merged, [{ ...MARKED, pulled: !dirty }]);
    assert.deepEqual([result.removed, result.failed], [[], []]);
    assert.equal(world.pulledMain(), dirty ? 0 : 1);
    assertFoldersGone();
    assertClosed();
    assert.equal(world.listed(), 1);
    assert.deepEqual(world.github.commands.filter((line) => line.includes('closingIssuesReferences')), []);

    const second = await world.next();

    assert.deepEqual([second.merged, second.removed], [[], []]);
    assert.equal(world.listed(), 1);
    assert.deepEqual(world.logged(), [[ISSUE, PR]]);
  });
}

test('TC-merged-on-github-01 a task whose issue is still open is left as it is and its pull requests are not read', async () => {
  world.github.issues[ISSUE].state = 'OPEN';

  const result = await world.next();

  assert.equal(world.listed(), 0);
  assert.deepEqual([result.merged, result.removed], [[], []]);
  assert.deepEqual(result.waiting.map(({ issue }) => issue), [ISSUE]);
  assert.deepEqual(world.card(), ['Waiting for owner', 'flutter']);
  assert.equal(world.folderStays(), true);
});

test('the row of a task merged on GitHub goes last, after its folders, its card and its report', async () => {
  const { service, stateDir } = world.context;
  let atRow = null;
  const removeRow = async (issue) => {
    const { reports } = readCarried(stateDir).get(`pr ${PR}`);
    atRow = { folder: world.folderStays(), ledger: ledgerEntries().map(({ state }) => state), logged: world.logged(), reports };
    return service.removeRow(issue);
  };

  await world.next({ service: { ...service, removeRow } });

  assert.deepEqual(atRow, { folder: false, ledger: ['left'], logged: [[ISSUE, PR]], reports: { merged: [MARKED] } });
  assert.deepEqual(world.journal, ['git pull', 'worktree removed flutter-pause-upload', `branch deleted ${BRANCH}`, `board ${ISSUE} Done`, `agent ${ISSUE} cleared`, `row ${ISSUE} removed`]);
});

test('the marks of the post, of the checks and of the column the card left are forgotten with a merge on GitHub', async () => {
  const { stateDir } = world.context;
  markPosted(stateDir, `card ${ISSUE} ${PR}`);
  markChecked(stateDir, `card ${ISSUE} ${PR}`, { sha: 'beef205' });
  setHandedOverFrom(stateDir, ISSUE, 'blocked');

  await world.next();

  const { posted, checked, handedOver } = openState(stateDir).data;
  assert.deepEqual([posted, checked, handedOver], [{}, {}, {}]);
});

test('TC-merged-on-github-04 a branch with commits the merged pull request does not hold keeps its worktree, and the rest of the task ends', async () => {
  world.github.failing.add(CONTAINED);

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...MARKED, worktreeNotRemoved: { path: world.worktree, reason: KEPT } }]);
  assert.deepEqual([result.removed, result.failed], [[], []]);
  assert.equal(world.folderStays(), true);
  assert.equal(world.branchDeleted(), false);
  assert.equal(world.github.commands.filter((line) => line === FETCH).length, 1);
  assertClosed();
});

test('TC-merged-on-github-04 a branch contained in the head once that is fetched goes with its worktree', async (t) => {
  world.github.failing.add(CONTAINED);
  wrapRunner(t, (answer, { line }) => {
    if (line === FETCH) world.github.failing.delete(CONTAINED);
    return answer();
  });

  const result = await world.next();

  assert.deepEqual(result.merged, [MARKED]);
  assertFoldersGone();
  assertClosed();
});

test('a branch that is gone already needs no check of its commits', async (t) => {
  world.github.failing.add(CONTAINED);
  wrapRunner(t, (answer, { line }) => (line === `git rev-parse --verify --quiet refs/heads/${BRANCH}` ? refusedCommand('') : answer()));

  const result = await world.next();

  assert.deepEqual(result.merged, [MARKED]);
  assert.equal(world.github.commands.includes(FETCH), false);
  assert.equal(world.folderStays(), false);
});
