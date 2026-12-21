import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { ISSUE, PR } from '../support.mjs';
import { cardOf, cardWorld } from './support.mjs';

const REASON = `PR #${PR} changed after the checks.`;
const HEAD_MOVED = { ok: false, sha: null, refusal: 'head_moved', reason: REASON, trailer: null };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-card-names-checked-head-05 a merge refused with head_moved reaches notMerged, keeps the card with the owner, and a ready on C posts one new card naming C', async () => {
  world = await cardWorld();
  const posted = await world.readyCard();
  assert.deepEqual(posted, { ok: true });
  assert.equal(world.column(), 'Waiting for owner');
  const event = world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: HEAD_MOVED });
  world.forget();

  const result = await steps.next(world.context);

  assert.deepEqual(result.notMerged, [{ pr: PR, issue: ISSUE, refusal: 'head_moved', reason: REASON }]);
  assert.deepEqual(result.merged, []);
  assert.equal(world.column(), 'Waiting for owner');
  assert.deepEqual(world.github.commands.filter((line) => line.startsWith('git pull')), []);
  assert.equal(event.acked, true);

  const { commit } = world.pushOneMore();
  world.pull.head = commit;
  world.forget();

  const again = await world.readyCard();

  assert.deepEqual(again, { ok: true });
  assert.equal(world.cardPosts(), 2);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head), cardOf(commit)]);
  assert.equal(world.column(), 'Waiting for owner');
});
