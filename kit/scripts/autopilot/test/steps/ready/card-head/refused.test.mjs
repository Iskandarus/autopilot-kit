import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FOUR, short } from '../head/support.mjs';
import { PR, notCommitRefusal } from '../support.mjs';
import { cardOf, cardWorld } from './support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const notCommits = [
  { name: 'feed000', head: 'feed000' },
  { name: 'a 64-character head', head: 'ab'.repeat(32) },
  { name: '40 upper-case A', head: 'A'.repeat(40) },
];

for (const { name, head } of notCommits) {
  test(`TC-card-names-checked-head-03 ready refuses a pull request head that is not a 40-character lowercase commit before any check: ${name}`, async () => {
    world = await cardWorld();
    world.pull.head = head;
    world.forget();

    const result = await world.readyCard();

    assert.deepEqual(result, { ok: false, reason: notCommitRefusal(head) });
    assert.ok(result.reason.includes(head) && result.reason.includes(`#${PR}`) && result.reason.includes('no check ran') && result.reason.includes('nothing went to the owner'), result.reason);
    assert.equal(world.cardPosts(), 0);
    assert.deepEqual(world.sleeps, []);
    assert.equal(world.row(), 'progress');
    world.assertNothingRan();
  });
}

const HEAD_DETAIL = [{ type: 'string_pattern_mismatch', loc: ['body', 'head'], msg: "String should match pattern '^[0-9a-f]{40}$'", input: 'x' }];

test('TC-card-names-checked-head-04 a 422 naming head is answered with no retry, marks nothing posted and leaves the column and the row', async () => {
  world = await cardWorld();
  world.service.state.cardAnswers.push([422, { detail: HEAD_DETAIL }]);

  const result = await world.readyCard();

  assert.deepEqual(result, {
    ok: false,
    reason: `The checks passed on ${short(world.head)}, but the service refused the head of the card: POST /api/cards answered 422: ${JSON.stringify(HEAD_DETAIL)}. Nothing went to the owner and the card is not marked sent: tell the owner.`,
  });
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.cardPosts(), 1);
  assert.deepEqual(world.service.state.cards, []);
  assert.equal(world.column(), 'In progress');
  assert.equal(world.row(), 'progress');
  world.forget();

  const second = await world.readyCard();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), []);
  assert.equal(world.cardPosts(), 2);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
});
