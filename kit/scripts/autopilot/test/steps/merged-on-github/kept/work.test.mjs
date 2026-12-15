import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { BRANCH, ISSUE, ON_GITHUB, PR, PRESSED, PRESSED_LATE, mergedWorld, refusedCommand, wrapRunner } from '../support.mjs';

const CONTAINED = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
const LOOKUP = `git rev-parse --verify --quiet refs/heads/${BRANCH}`;
const LISTING = 'git status --porcelain -z';
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => `app/lib/${name}.dart`);
const UNCOMMITTED = `The worktree has uncommitted changes: ${FILES.slice(0, 5).join(', ')} and 2 more, so it and ${BRANCH} stay.`;
const NOT_LISTED = `Git could not list the uncommitted changes of the worktree, so it and ${BRANCH} stay.`;
const UNMERGED = `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.`;
const { onGitHub, ...FROM_THE_BOT } = ON_GITHUB;
const MERGED_BEFORE = { ...FROM_THE_BOT, sha: null, mergedBefore: true };

let world;

beforeEach(async () => {
  world = await mergedWorld();
});

afterEach(() => world.service.close());

const press = (data) => world.service.addEvent('merge', { issue: ISSUE, pr: PR, data });

const pullReads = () => world.github.commands.filter((line) => line.startsWith('gh api') && line.includes(`/pulls/${PR}`)).length;

const linkWorktree = () => writeFileSync(join(world.worktree, '.git'), '');

function leaveFilesUncommitted() {
  linkWorktree();
  world.github.dirtyIn[resolve(world.worktree)] = [...FILES.slice(0, 6).map((path) => ` M ${path}`), `?? ${FILES[6]}`].join('\n');
}

function refuseListing() {
  linkWorktree();
  world.github.failing.add(LISTING);
}

const leaveCommitsUnmerged = () => world.github.failing.add(CONTAINED);

function assertEnded(result, entry, stays) {
  assert.deepEqual([result.merged, result.removed, result.failed], [[entry], [], []]);
  assert.deepEqual([world.folderStays(), world.branchDeleted()], [stays, !stays]);
  assert.deepEqual([world.card(), world.rows(), world.logged()], [['Done', null], [], [[ISSUE, PR]]]);
}

const FOUND = { how: 'found on GitHub', act: () => {}, entry: ON_GITHUB };
const PRESSED_AFTER = { how: 'pressed after it was made', act: () => press(PRESSED_LATE), entry: MERGED_BEFORE };
const WORK = [
  { name: 'uncommitted changes', leave: leaveFilesUncommitted, reason: UNCOMMITTED },
  { name: 'changes git cannot list', leave: refuseListing, reason: NOT_LISTED },
  { name: 'commits the pull request does not hold', leave: leaveCommitsUnmerged, reason: UNMERGED },
];

for (const { how, act, entry } of [FOUND, PRESSED_AFTER]) {
  for (const { name, leave, reason } of WORK) {
    test(`a merge ${how} keeps a worktree with ${name} and its branch, and ends the rest of the task`, async () => {
      leave();
      act();

      assertEnded(await world.next(), { ...entry, worktreeNotRemoved: { path: world.worktree, reason } }, true);
    });
  }

  test(`a merge ${how} sweeps a folder that holds no .git whatever git says of it`, async () => {
    world.github.dirtyIn[resolve(world.worktree)] = true;
    act();

    assertEnded(await world.next(), entry, false);
  });
}

test('uncommitted changes keep the worktree of a branch that is gone already', async (t) => {
  leaveFilesUncommitted();
  wrapRunner(t, (answer, { line }) => (line === LOOKUP ? refusedCommand('') : answer()));

  const result = await world.next();

  assert.deepEqual(result.merged.map(({ worktreeNotRemoved }) => worktreeNotRemoved?.reason), [UNCOMMITTED]);
  assert.equal(world.folderStays(), true);
});

test('a worktree the tidy-up kept stays when the owner presses the old card after it', async () => {
  leaveCommitsUnmerged();
  await world.next();
  press(PRESSED_LATE);

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...MERGED_BEFORE, worktreeNotRemoved: { path: world.worktree, reason: UNMERGED } }]);
  assert.deepEqual([world.folderStays(), world.branchDeleted(), pullReads()], [true, false, 1]);
});

test('a press on a card merged before reads its pull request once when the branch is gone', async (t) => {
  wrapRunner(t, (answer, { line }) => (line === LOOKUP ? refusedCommand('') : answer()));
  press(PRESSED_LATE);

  const result = await world.next();

  assert.deepEqual([result.merged, pullReads()], [[MERGED_BEFORE], 1]);
});

test('a press on a card merged before whose check fails stays an event until the next next', async () => {
  world.github.timingOut.add(LOOKUP);
  const event = press(PRESSED_LATE);

  const failed = await world.next();

  assert.deepEqual(failed.failed.map(({ id, kind, carriedOut }) => [id, kind, carriedOut]), [[event.id, 'merge', undefined]]);
  assert.deepEqual([failed.merged, failed.removed, world.rows()], [[], [], [ISSUE]]);
  assert.deepEqual([world.folderStays(), world.branchDeleted(), world.service.state.events[0].acked], [true, false, false]);

  world.github.timingOut.delete(LOOKUP);

  assertEnded(await world.next(), MERGED_BEFORE, false);
});

test('a press that merged the pull request itself removes the worktree without the checks', async () => {
  leaveFilesUncommitted();
  leaveCommitsUnmerged();
  press(PRESSED);

  const result = await world.next();

  assert.deepEqual([result.merged[0].pr, world.branchDeleted(), pullReads()], [PR, true, 1]);
  assert.equal(world.github.commands.some((line) => line.startsWith(LISTING) || line.startsWith(CONTAINED)), false);
});
