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

const TITLE_DETAIL = [{ type: 'string_too_long', loc: ['body', 'title'], msg: 'String should have at most 200 characters', input: 'x' }];
const STRING_DETAIL = 'Unprocessable card: refused by the test';
const notTaken = (detail) => `The checks passed, but the service did not take the card: POST /api/cards answered 422: ${detail}. Call ready again once it answers.`;

test('ready answers a 422 whose detail names another field than head, or is a string, with retry and marks nothing posted', async () => {
  world = await cardWorld();
  world.service.state.cardAnswers.push([422, { detail: TITLE_DETAIL }], [422, { detail: STRING_DETAIL }]);

  const title = await world.readyCard();
  world.forget();
  const string = await world.readyCard();
  world.forget();
  const third = await world.readyCard();

  assert.deepEqual(title, { ok: false, retry: true, reason: notTaken(JSON.stringify(TITLE_DETAIL)) });
  assert.deepEqual(string, { ok: false, retry: true, reason: notTaken(STRING_DETAIL) });
  assert.deepEqual(third, { ok: true });
  assert.equal(world.cardPosts(), 3);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
});
