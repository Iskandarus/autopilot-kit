import { DOC, ISSUE, PR, REVERT_BRANCH, gitIn, redWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

const REVERT_PR = 413;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function revertOpened() {
  world = await redWorld();
  const merged = await world.sessionMerge();
  assert.equal((await world.baseline()).revert?.pr, REVERT_PR);
  world.syncRevertHead(REVERT_PR);
  return merged;
}

/** Puts one changed line into the revert commit, keeping its parent and message, and pushes it as the head of the revert pull request. */
function changeOneLine() {
  gitIn(world.worktree, 'fetch', '-q', 'origin');
  gitIn(world.worktree, 'checkout', '-q', '--detach', `refs/remotes/origin/${REVERT_BRANCH}`);
  const file = join(world.worktree, DOC);
  writeFileSync(file, readFileSync(file, 'utf8').replace('line 10\n', 'line ten\n'));
  gitIn(world.worktree, 'commit', '-q', '-a', '--amend', '--no-edit');
  gitIn(world.worktree, 'push', '-q', '-f', 'origin', `HEAD:refs/heads/${REVERT_BRANCH}`);
  return world.syncRevertHead(REVERT_PR);
}

const revertPuts = () => world.puts().filter(({ line }) => line.includes(`/pulls/${REVERT_PR}/merge`));

test('TC-revert-red-auto-merge-05 a revert whose diff differs by one line from the inverse of the merge is refused with notARevert and no PUT', async () => {
  const merged = await revertOpened();
  const head = changeOneLine();
  assert.equal(gitIn(world.origin, 'rev-parse', `${head}~1`), merged);

  const answer = await world.mergeRevert(REVERT_PR);

  assert.deepEqual(answer, { ok: false, code: 'notARevert', reason: `the change of pull request #${REVERT_PR} is not the exact inverse of ${merged.slice(0, 12)}` });
  assert.deepEqual(revertPuts(), []);
  assert.equal(world.github.pulls[REVERT_PR].state ?? 'OPEN', 'OPEN');
});

test('TC-revert-red-auto-merge-05 a revert of a merge without the auto-merged label is refused with notARevert and no PUT', async () => {
  await revertOpened();
  world.github.issues[PR].labels = [];

  const answer = await world.mergeRevert(REVERT_PR);

  assert.deepEqual(answer, { ok: false, code: 'notARevert', reason: `pull request #${PR} has no auto-merged label, so the session did not merge it` });
  assert.deepEqual(revertPuts(), []);
});

const OWNER_PR = 401;
const lines = (from, to, changed) => Array.from({ length: to - from + 1 }, (_, at) => (from + at === changed ? `changed ${changed}` : `line ${from + at}`));
const ONE_LINE = { [DOC]: lines(1, 20, 10).join('\n') };
const TWIN = lines(7, 13, 10);

/** The session merges a change of line 10 alone, baseline opens its revert, and the owner then lands on main a twin of the merged lines and their context at the end of the file. */
async function twinLanded() {
  world = await redWorld({ files: ONE_LINE });
  const merged = await world.sessionMerge();
  assert.equal((await world.baseline()).revert?.pr, REVERT_PR);
  world.landOnMain(OWNER_PR, { [DOC]: [...lines(1, 20, 10), ...TWIN].join('\n') }, { title: 'Repeat x' });
  return merged;
}

/** Rebuilds the revert on main as it stands with `occurrence` (first or last) of the changed line put back, keeping the revert's message, and pushes it as the head of the revert pull request. */
function revertOnMain(occurrence) {
  gitIn(world.worktree, 'fetch', '-q', 'origin');
  gitIn(world.worktree, 'checkout', '-q', '--detach', 'refs/remotes/origin/main');
  const file = join(world.worktree, DOC);
  const text = readFileSync(file, 'utf8');
  const at = occurrence === 'first' ? text.indexOf('changed 10') : text.lastIndexOf('changed 10');
  writeFileSync(file, `${text.slice(0, at)}line 10${text.slice(at + 'changed 10'.length)}`);
  gitIn(world.worktree, 'commit', '-q', '-a', '-C', `refs/remotes/origin/${REVERT_BRANCH}`);
  gitIn(world.worktree, 'push', '-q', '-f', 'origin', `HEAD:refs/heads/${REVERT_BRANCH}`);
  return world.syncRevertHead(REVERT_PR);
}

test('TC-revert-red-auto-merge-05 a revert that undoes the same lines at another place of the file is refused with notARevert and no PUT', async () => {
  const merged = await twinLanded();
  revertOnMain('last');

  const answer = await world.mergeRevert(REVERT_PR);

  assert.deepEqual(answer, { ok: false, code: 'notARevert', reason: `the change of pull request #${REVERT_PR} is not the exact inverse of ${merged.slice(0, 12)}` });
  assert.deepEqual(revertPuts(), []);
});

test('TC-revert-red-auto-merge-05 a revert rebuilt on a main that moved since is merged when it undoes the very lines of the merge', async () => {
  await twinLanded();
  const head = revertOnMain('first');

  const answer = await world.mergeRevert(REVERT_PR);

  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.equal(answer.reverted, PR);
  assert.deepEqual(revertPuts().map(({ body }) => body.sha), [head]);
  assert.equal(world.github.issues[ISSUE].state, 'OPEN');
});
