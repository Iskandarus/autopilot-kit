import { ISSUE, PR, RED_CHECK, REVERT_BRANCH, SUBJECT, gitIn, redWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { wrapRunner } from '../../../shell.mjs';
import { pullUrl } from '../../support/fake-github.mjs';

const REVERT_PR = 413;
const REVERT_TITLE = `Revert "${SUBJECT}"`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The session merges 412 into a main that turns red, and baseline runs on it. */
async function redAfterSessionMerge() {
  world = await redWorld();
  const merged = await world.sessionMerge();
  const red = await world.baseline();
  return { merged, red };
}

test('TC-revert-red-auto-merge-01 baseline on a red main after one merge by the session opens a revert of exactly that merge', async () => {
  const { merged, red } = await redAfterSessionMerge();

  assert.equal(red.ok, false);
  assert.equal(red.result, 'fail');
  assert.deepEqual(red.failures, [RED_CHECK]);
  assert.deepEqual(red.revert, { pr: REVERT_PR, url: pullUrl(REVERT_PR), branch: REVERT_BRANCH, issue: ISSUE, reverts: PR });
  assert.equal(red.paused, undefined);
  const branch = `refs/heads/${REVERT_BRANCH}`;
  assert.deepEqual(gitIn(world.origin, 'log', '--format=%s', `${merged}..${branch}`).split('\n'), [REVERT_TITLE]);
  assert.equal(world.at(`${branch}~1`), merged);
  assert.equal(world.at(`${branch}^{tree}`), world.at(`${merged}~1^{tree}`));
  assert.deepEqual({ branch: world.github.pulls[REVERT_PR].branch, base: world.github.pulls[REVERT_PR].base, title: world.github.pulls[REVERT_PR].title }, { branch: REVERT_BRANCH, base: 'main', title: REVERT_TITLE });
});

test('TC-revert-red-auto-merge-01 merge of the revert squash-merges it, reopens 501 in Todo with reopened, logs a revert round and comments once with the PR and the red check', async () => {
  const { merged } = await redAfterSessionMerge();
  const head = world.syncRevertHead(REVERT_PR);

  const answer = await world.mergeRevert(REVERT_PR);

  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.equal(answer.merged, true);
  assert.equal(answer.reverted, PR);
  const puts = world.puts().filter(({ line }) => line.includes(`/pulls/${REVERT_PR}/merge`));
  assert.deepEqual(puts.map(({ body }) => ({ sha: body.sha, method: body.merge_method })), [{ sha: head, method: 'squash' }]);
  assert.equal(world.github.issues[ISSUE].state, 'OPEN');
  assert.equal(world.github.board.get(ISSUE), 'Todo');
  assert.ok(world.github.issues[ISSUE].labels.includes('reopened'));
  assert.deepEqual(world.rounds(), [{ issue: ISSUE, kind: 'revert' }]);
  assert.deepEqual(world.commentsOn(ISSUE).filter((comment) => comment.includes(`#${REVERT_PR}`)), [`PR #${PR} is reverted by #${REVERT_PR}: main was red at ${merged.slice(0, 12)} on ${RED_CHECK}. The task is open again: start it over on origin/main.`]);
  assert.deepEqual(world.github.issues[REVERT_PR].labels, ['auto-merged']);
  assert.deepEqual(world.events('reverted').map(({ issue, pr, auto }) => ({ issue, pr, auto })), [{ issue: ISSUE, pr: REVERT_PR, auto: true }]);
  assert.deepEqual(world.notices().filter((notice) => notice === text('revertedBySession', { url: pullUrl(REVERT_PR), title: REVERT_TITLE, pr: REVERT_PR })).length, 1);
});

test('TC-revert-red-auto-merge-01 a repeated merge of the revert sends no second PUT and does nothing twice', async () => {
  await redAfterSessionMerge();
  world.syncRevertHead(REVERT_PR);
  assert.equal((await world.mergeRevert(REVERT_PR)).ok, true);

  const again = await world.mergeRevert(REVERT_PR);

  assert.equal(again.ok, true, JSON.stringify(again));
  assert.equal(again.before, true);
  assert.equal(world.puts().filter(({ line }) => line.includes(`/pulls/${REVERT_PR}/merge`)).length, 1);
  assert.deepEqual(world.rounds(), [{ issue: ISSUE, kind: 'revert' }]);
  assert.equal(world.commentsOn(ISSUE).filter((comment) => comment.includes(`#${REVERT_PR}`)).length, 1);
});

/** Fails the read of the message of `head` that names the reverted commit, as a git that cannot read it does; answers the unwrap. */
const messageUnread = (head) => wrapRunner((next, command, args, options) => (command === 'git' && args.join(' ') === `log -1 --format=%B ${head}` ? { ok: false, status: 128, timedOut: false, stdout: '', stderr: `fatal: bad object ${head}` } : next(command, args, options)));

test('TC-revert-red-auto-merge-01 a merge of the revert whose reverted commit cannot be read keeps its marks, and the next merge finishes it without logging or telling twice', async () => {
  const { merged } = await redAfterSessionMerge();
  const head = world.syncRevertHead(REVERT_PR);
  const unwrap = messageUnread(head);
  let first;
  try {
    first = await world.mergeRevert(REVERT_PR);
  } finally {
    unwrap();
  }
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.merged, true);
  assert.equal(first.reverted, undefined);
  assert.match(first.notDone[0], /^reverted: .*bad object/s);

  const again = await world.mergeRevert(REVERT_PR);

  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual({ before: again.before, reverted: again.reverted, notDone: again.notDone }, { before: true, reverted: PR, notDone: undefined });
  assert.equal(world.puts().filter(({ line }) => line.includes(`/pulls/${REVERT_PR}/merge`)).length, 1);
  assert.equal(world.events('reverted').length, 1);
  assert.equal(world.notices().filter((notice) => notice === text('revertedBySession', { url: pullUrl(REVERT_PR), title: REVERT_TITLE, pr: REVERT_PR })).length, 1);
  assert.deepEqual(world.rounds(), [{ issue: ISSUE, kind: 'revert' }]);
  assert.deepEqual(world.commentsOn(ISSUE).filter((comment) => comment.includes(`#${REVERT_PR}`)), [`PR #${PR} is reverted by #${REVERT_PR}: main was red at ${merged.slice(0, 12)} on ${RED_CHECK}. The task is open again: start it over on origin/main.`]);
});
