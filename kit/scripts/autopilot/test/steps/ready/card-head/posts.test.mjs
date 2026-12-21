import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FOUR } from '../head/support.mjs';
import { cardOf, cardWorld } from './support.mjs';

const C = 'c0'.repeat(20);
const READS_BEFORE_POST = 3;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-card-names-checked-head-01 ready that passes every gate posts one card naming the commit A its checks passed on', async () => {
  world = await cardWorld();

  const result = await world.readyCard();

  assert.deepEqual(result, { ok: true });
  assert.equal(world.cardPosts(), 1);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
  assert.match(world.head, /^[0-9a-f]{40}$/);
  assert.deepEqual(world.ran(), FOUR);
  assert.equal(world.column(), 'Waiting for owner');
});

test('TC-card-names-checked-head-02 a head GitHub shows only after the post never reaches the card: head moves after the post', async () => {
  world = await cardWorld();
  const checked = world.head;
  world.showLate(checked, C, READS_BEFORE_POST);

  const result = await world.readyCard();

  assert.deepEqual(result, { ok: true });
  assert.equal(world.pull.head, C);
  assert.equal(world.cardPosts(), 1);
  assert.deepEqual(world.service.state.cards, [cardOf(checked)]);
  assert.equal(world.column(), 'Waiting for owner');
});

test('TC-card-names-checked-head-02 a card refused once with 502 is posted naming A when the next ready reuses the checks on A: card refused once, then checks reused on A', async () => {
  world = await cardWorld();
  world.service.state.cardAnswers.push([502, { detail: 'Telegram did not take the card: refused by the test' }]);
  const first = await world.readyCard();
  assert.equal(first.retry, true, first.reason);
  assert.deepEqual(world.service.state.cards, []);
  world.forget();

  const second = await world.readyCard();

  assert.deepEqual(second, { ok: true });
  assert.deepEqual(world.ran(), []);
  assert.equal(world.cardPosts(), 2);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
  assert.equal(world.column(), 'Waiting for owner');
});

test('TC-card-names-checked-head-02 a ready after a handover that failed after the post sends no second card: handover retried', async () => {
  world = await cardWorld();
  world.github.writesRefused = true;
  const first = await world.readyCard();
  assert.equal(first.retry, true, first.reason);
  assert.equal(world.cardPosts(), 1);
  world.github.writesRefused = false;
  world.forget();

  const second = await world.readyCard();

  assert.equal(second.ok, true, second.reason);
  assert.deepEqual(world.ran(), []);
  assert.equal(world.cardPosts(), 1);
  assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
  assert.equal(world.column(), 'Waiting for owner');
});
