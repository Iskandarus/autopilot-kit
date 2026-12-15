import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { LOCK_HELD, heldLock } from '../../service/state/held-lock.mjs';
import { BRANCH, ISSUE, LIST, ON_GITHUB, PR, mergedWorld, refusedCommand, wrapRunner } from './support.mjs';

const LIST_REFUSED = 'gh: Resource not accessible by personal access token (HTTP 403)';
const NOT_READ = new RegExp(`^The pull requests of ${BRANCH} could not be read, so nothing of the task was tidied up\\.$`);
const WAITING = ['Waiting for owner', 'flutter'];

let world;

beforeEach(async () => {
  world = await mergedWorld();
});

afterEach(() => world.service.close());

function refuseList() {
  world.github.restFailures[LIST] = [LIST_REFUSED];
  return () => {};
}

function refuseBoard() {
  world.github.writesRefused = true;
  return () => { world.github.writesRefused = false; };
}

function holdState() {
  const lock = heldLock(world.context);
  world.context.stateLock = lock.clock;
  lock.hold();
  return lock.release;
}

const EXAMPLES = [
  { name: 'the list of the pull requests refused', fail: refuseList, reason: NOT_READ, pr: {}, untouched: true },
  { name: 'the writes of the board refused', fail: refuseBoard, reason: new RegExp(`^The card of issue ${ISSUE} did not move to Done\\.$`), pr: { pr: PR }, untouched: false },
  { name: 'the lock of the state file held', fail: holdState, reason: LOCK_HELD, pr: { pr: PR }, untouched: true },
];

for (const { name, fail, reason, pr, untouched } of EXAMPLES) {
  test(`TC-merged-on-github-05 a tidy-up that meets ${name} is in failed, and the next next does it`, async () => {
    const mend = fail();

    const failed = await world.next();

    assert.deepEqual([failed.merged, failed.removed], [[], []]);
    const [{ reason: said, ...entry }, ...others] = failed.failed;
    assert.deepEqual([entry, others], [{ id: null, kind: 'merge', issue: ISSUE, ...pr, onGitHub: true }, []]);
    assert.match(said, reason);
    assert.deepEqual(world.rows(), [ISSUE]);
    assert.equal(world.folderStays(), untouched);
    if (untouched) assert.deepEqual(world.card(), WAITING);

    mend();
    const result = await world.next();

    assert.deepEqual(result.merged, [ON_GITHUB]);
    assert.deepEqual([result.removed, result.failed], [[], []]);
    assert.deepEqual(world.card(), ['Done', null]);
    assert.equal(world.folderStays(), false);
    assert.deepEqual([world.rows(), world.logged()], [[], [[ISSUE, PR]]]);
  });
}

const LOOKUP = `git rev-parse --verify --quiet refs/heads/${BRANCH}`;
const COMPARED = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
const NO_LOOKUP = `Git could not say whether ${BRANCH} still exists, so its worktree and branch stay for now.`;

function timeOut(t, command) {
  world.github.timingOut.add(command);
  return () => world.github.timingOut.delete(command);
}

function breakOff(t, command) {
  let broken = true;
  wrapRunner(t, (answer, { line }) => (broken && line.startsWith(command) ? refusedCommand('fatal: not a git repository', 128) : answer()));
  return () => { broken = false; };
}

const NO_COMPARISON = `Git could not compare the head of pull request #${PR} with the branch, so whether it holds every commit of ${BRANCH} is not known.`;

const UNANSWERED = [
  { name: 'the look for the branch timed out', command: LOOKUP, stop: timeOut, reason: NO_LOOKUP },
  { name: 'the look for the branch ended with another code', command: LOOKUP, stop: breakOff, reason: NO_LOOKUP },
  { name: 'the comparison of the commits timed out', command: COMPARED, stop: timeOut, reason: NO_COMPARISON },
  { name: 'the comparison of the commits ended with another code', command: COMPARED, stop: breakOff, reason: NO_COMPARISON },
];

for (const { name, command, stop, reason } of UNANSWERED) {
  test(`a branch is never taken for gone or merged when ${name}`, async (t) => {
    const mend = stop(t, command);

    const failed = await world.next();

    assert.deepEqual(failed.failed, [{ id: null, kind: 'merge', issue: ISSUE, pr: PR, onGitHub: true, reason }]);
    assert.deepEqual([failed.merged, failed.removed, world.rows()], [[], [], [ISSUE]]);
    assert.deepEqual([world.folderStays(), world.branchDeleted(), world.card()], [true, false, WAITING]);

    mend();
    const result = await world.next();

    assert.deepEqual([result.merged, result.failed], [[ON_GITHUB], []]);
    assert.equal(world.folderStays(), false);
  });
}

test('a head that cannot be fetched leaves the worktree, the card and the row for the next next', async (t) => {
  const contained = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
  let offline = true;
  wrapRunner(t, (answer, { line }) => {
    if (offline && (line.startsWith(contained) || line.startsWith('git fetch origin refs/pull/'))) return refusedCommand('could not resolve host');
    return answer();
  });

  const failed = await world.next();

  assert.deepEqual(failed.failed.map(({ issue, reason }) => [issue, reason]), [[ISSUE, `The head of pull request #${PR} could not be fetched, so whether it holds every commit of ${BRANCH} is not known.`]]);
  assert.deepEqual([failed.merged, failed.removed, world.rows()], [[], [], [ISSUE]]);
  assert.deepEqual([world.folderStays(), world.branchDeleted(), world.card()], [true, false, WAITING]);

  offline = false;
  const result = await world.next();

  assert.deepEqual([result.merged, result.failed], [[ON_GITHUB], []]);
  assert.equal(world.folderStays(), false);
});

test('a row the service does not remove is in failed, and the next next reports the merge without tidying up again', async () => {
  const route = `DELETE /api/roadmap/rows/${ISSUE}`;
  world.service.state.unanswered.add(route);

  const failed = await world.next();

  assert.deepEqual([failed.merged, failed.removed], [[], []]);
  assert.deepEqual(failed.failed.map(({ issue, pr, reason }) => [issue, pr, reason]), [[ISSUE, PR, `The row of issue ${ISSUE} did not leave the roadmap.`]]);

  world.service.state.unanswered.delete(route);
  const result = await world.next();

  assert.deepEqual([result.merged, result.removed, result.failed], [[ON_GITHUB], [], []]);
  assert.deepEqual([world.pulledMain(), world.listed(), world.rows(), world.logged()], [1, 1, [], [[ISSUE, PR]]]);
  assert.deepEqual((await world.next()).merged, []);
});
