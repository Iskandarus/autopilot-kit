import { DOC, ISSUE, PR, RED_CHECK, gitIn, redWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { assertCardAndRefusal } from '../../owner/merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const SESSION_PR = 400;
const OWNER_PR = 401;

const PAUSED = { ok: false, result: 'fail', red: true, paused: true };

const revertBranches = () => gitIn(world.origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/revert/');

/** Asserts that the owner was asked once, on an issue of its own, with every merge of `subjects` named in the question. */
function assertAskedOnce(answer, subjects) {
  assert.equal(world.service.state.questions.length, 1);
  assert.equal(world.events('ask').length, 1);
  const question = world.commentsOn(answer.issue).find((comment) => comment.startsWith('Main is red at'));
  for (const subject of subjects) assert.ok(question.includes(subject), subject);
  assert.ok(question.includes(answer.reason), answer.reason);
}

/** Rebases 412 on the main that moved under it, as its author would, keeping its patch and so its review. */
function rebasePull() {
  gitIn(world.worktree, 'fetch', '-q', 'origin');
  gitIn(world.worktree, 'rebase', '-q', 'refs/remotes/origin/main');
  gitIn(world.worktree, 'push', '-q', '-f', 'origin', 'HEAD:refs/heads/core/x-one');
  world.head = gitIn(world.worktree, 'rev-parse', 'HEAD');
  world.github.pulls[PR].head = world.head;
}

test('TC-revert-red-auto-merge-02 a red main after two merges, one by the session, pauses merges by the session, asks the owner once and pushes no revert', async () => {
  world = await redWorld();
  world.landOnMain(SESSION_PR, { 'kit/a.md': 'a' }, { auto: true, title: 'Add a' });
  world.landOnMain(OWNER_PR, { 'kit/b.md': 'b' }, { title: 'Add b' });

  const red = await world.baseline();

  assert.deepEqual({ ok: red.ok, result: red.result, red: red.red, paused: red.paused }, PAUSED);
  assert.equal(red.reason, 'main is red after 2 merges since the last green commit');
  assert.equal(world.state().mergesPaused.reason, red.reason);
  assert.equal(red.revert, undefined);
  assert.equal(revertBranches(), '');
  assertAskedOnce(red, [`Add a (#${SESSION_PR})`, `Add b (#${OWNER_PR})`]);

  const again = await world.baseline();
  assert.equal(again.paused, true);
  assert.equal(world.service.state.questions.length, 1);

  rebasePull();
  await assertCardAndRefusal(world, { code: 'paused', key: 'sessionMergePaused' });
});

const KEEP = 'Keep merges by the session paused (recommended)';

test('TC-revert-red-auto-merge-02 once the owner pressed Keep, a later red baseline keeps the pause and asks no new question', async () => {
  world = await redWorld();
  world.landOnMain(SESSION_PR, { 'kit/a.md': 'a' }, { auto: true, title: 'Add a' });
  world.landOnMain(OWNER_PR, { 'kit/b.md': 'b' }, { title: 'Add b' });
  const red = await world.baseline();
  world.service.addEvent('answer', { issue: red.issue, data: { kind: 'option', option: 0, text: KEEP } });
  await world.next();

  const again = await world.baseline();

  assert.deepEqual({ ok: again.ok, result: again.result, red: again.red, paused: again.paused }, PAUSED);
  assert.equal(again.issue, red.issue);
  assert.equal(again.asked, undefined);
  assert.equal(world.service.state.questions.length, 1);
  assert.equal(world.events('ask').length, 1);
  assert.equal(world.state().mergesPaused.reason, red.reason);
});

test('TC-revert-red-auto-merge-02 a revert that conflicts with a main that moved meanwhile pauses merges by the session and pushes no revert', async () => {
  world = await redWorld();
  const merged = await world.sessionMerge();
  world.landDuringCheck({ [DOC]: 'newer 1\nnew 2' }, 'Rewrite x');

  const red = await world.baseline();

  assert.deepEqual({ ok: red.ok, result: red.result, red: red.red, paused: red.paused }, PAUSED);
  assert.equal(red.reason, `the revert of ${merged.slice(0, 12)} conflicts`);
  assert.equal(world.state().mergesPaused.reason, red.reason);
  assert.equal(revertBranches(), '');
  assertAskedOnce(red, [`Add the first part of X (#${PR})`]);
  assert.equal((await world.automerge()).paused, true);
});

test('TC-revert-red-auto-merge-03 a red main whose one merge has no auto-merged label answers as before, with no revert and no pause', async () => {
  world = await redWorld();
  world.landOnMain(OWNER_PR, { 'kit/a.md': 'a' }, { title: 'Add a' });

  const red = await world.baseline();

  assert.equal(red.ok, false);
  assert.equal(red.result, 'fail');
  assert.deepEqual(red.failures, [RED_CHECK]);
  assert.deepEqual(red.since.merges.map(({ subject }) => subject), [`Add a (#${OWNER_PR})`]);
  for (const key of ['revert', 'paused', 'red', 'reason']) assert.equal(key in red, false, key);
  assert.equal(world.state().mergesPaused, undefined);
  assert.equal(revertBranches(), '');
  assert.deepEqual(world.service.state.questions, []);
  assert.deepEqual(Object.keys(world.github.pulls).map(Number).sort(), [OWNER_PR, PR]);
  assert.equal(world.github.issues[ISSUE].state, 'OPEN');
});
