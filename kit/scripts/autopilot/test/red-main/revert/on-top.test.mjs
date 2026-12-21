import { ISSUE, PR, gitIn, redWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { taskBody } from '../../owner/plan/support.mjs';

const REVERT_PR = 413;
const OTHER_BLOCKER = 372;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const body = (slug, more = '') => `${taskBody({ role: 'core', slug, doneWhen: '- [ ] AC1: it works.' })}${more}`;

/** Pushes a commit of work on `base` as the branch of `slug`. */
function branchOn(base, slug) {
  const commit = gitIn(world.root, 'commit-tree', `${base}^{tree}`, '-p', base, '-m', `Work on ${slug}`);
  gitIn(world.root, 'push', '-q', 'origin', `${commit}:refs/heads/core/${slug}`);
}

test('TC-revert-red-auto-merge-04 when the revert merges, the task whose branch holds the merge is told to rebase, an older branch gets nothing and a task that depends on 501 is blocked by it', async () => {
  world = await redWorld({ bodies: { 281: body('t-281'), 282: body('t-282'), 283: body('t-283', `\n## Dependencies\n\n- Blocked by #${ISSUE}.\n`) } });
  for (const [issue, status] of [[281, 'In progress'], [282, 'In progress'], [283, 'Todo']]) world.github.board.set(issue, status);
  const merged = await world.sessionMerge();
  branchOn(merged, 't-281');
  branchOn(world.main, 't-282');
  assert.equal((await world.baseline()).revert?.pr, REVERT_PR);
  world.syncRevertHead(REVERT_PR);

  const answer = await world.mergeRevert(REVERT_PR);

  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual({ rebaseTold: answer.rebaseTold, blocked: answer.blocked }, { rebaseTold: [281], blocked: [283] });
  assert.deepEqual(world.commentsOn(281), [`Main dropped PR #${PR} by a revert: rebase on origin/main and run ready again.`]);
  assert.deepEqual(world.commentsOn(282), []);
  assert.equal(world.github.board.get(282), 'In progress');
  assert.deepEqual(world.github.blockers[283], [[ISSUE, 'open']]);
  assert.equal(world.github.board.get(283), 'Blocked');
  assert.deepEqual(world.commentsOn(283), []);
});

test('TC-revert-red-auto-merge-04 when the revert merges, a task whose Dependencies only say it blocks the reverted task is left where it is', async () => {
  world = await redWorld({ bodies: { 283: body('t-283', `\n## Dependencies\n\n- Blocked by #${OTHER_BLOCKER}, #${ISSUE}.\n`), 284: body('t-284', `\n## Dependencies\n\n- Blocks #${ISSUE}.\n`) } });
  for (const issue of [283, 284]) world.github.board.set(issue, 'Todo');
  await world.sessionMerge();
  assert.equal((await world.baseline()).revert?.pr, REVERT_PR);
  world.syncRevertHead(REVERT_PR);

  const answer = await world.mergeRevert(REVERT_PR);

  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.deepEqual(answer.blocked, [283]);
  assert.equal(world.github.blockers[284], undefined);
  assert.equal(world.github.board.get(284), 'Todo');
});
