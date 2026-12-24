import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { wasPosted } from '../../../../service/state.mjs';
import { FOUR, short } from '../head/support.mjs';
import { ISSUE, PR } from '../support.mjs';
import { cardOf, cardWorld } from './support.mjs';

const TITLE_DETAIL = [{ type: 'string_too_long', loc: ['body', 'title'], msg: 'String should have at most 200 characters', input: 'x' }];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const markedSent = () => wasPosted(world.context.stateDir, `card ${ISSUE} ${PR} ${world.head}`, world.context.stateLock);

const REFUSALS = [
  ['422 with a list naming title', 422, TITLE_DETAIL, 'title: String should have at most 200 characters'],
  ['422 with a text', 422, 'Unprocessable card', 'Unprocessable card'],
  ['401', 401, 'A bearer token is required.', 'A bearer token is required'],
  ['413', 413, 'The request body is larger than 1000000 bytes.', 'The request body is larger than 1000000 bytes'],
];

for (const [name, status, detail, cause] of REFUSALS) {
  test(`TC-ready-card-refused-for-good-03 a card the service refuses is answered with its cause and no retry, and the next ready posts it with no check: ${name}`, async () => {
    world = await cardWorld();
    world.service.state.cardAnswers.push([status, { detail }]);

    const result = await world.readyCard();

    assert.deepEqual(result, { ok: false, reason: `The checks passed on ${short(world.head)}, but the service refused the card: POST /api/cards answered ${status}: ${cause}. The same card is refused again, so nothing went to the owner and the card is not marked sent: fix what it names and call ready again.` });
    assert.deepEqual(world.ran(), FOUR);
    assert.deepEqual(world.service.state.cards, []);
    assert.equal(markedSent(), false);
    assert.equal(world.column(), 'In progress');
    world.forget();

    const second = await world.readyCard();

    assert.deepEqual(second, { ok: true });
    assert.deepEqual(world.ran(), []);
    assert.equal(world.cardPosts(), 2);
    assert.deepEqual(world.service.state.cards, [cardOf(world.head)]);
    assert.equal(world.column(), 'Waiting for owner');
  });
}

function assertCalledAgain(result, message) {
  assert.deepEqual(result, { ok: false, retry: true, reason: `The checks passed, but the service did not take the card: ${message}. Call ready again once it answers.` });
  assert.deepEqual(world.service.state.cards, []);
  assert.equal(markedSent(), false);
  assert.equal(world.column(), 'In progress');
}

for (const status of [408, 429, 502]) {
  test(`TC-ready-card-refused-for-good-04 a card the service cannot take now is answered with retry and marks nothing sent: ${status}`, async () => {
    world = await cardWorld();
    world.service.state.cardAnswers.push([status, { detail: 'Not now' }]);

    assertCalledAgain(await world.readyCard(), `POST /api/cards answered ${status}: Not now`);
  });
}

test('TC-ready-card-refused-for-good-04 a card the service cannot take now is answered with retry and marks nothing sent: a closed service', async () => {
  world = await cardWorld();
  await world.service.close();

  assertCalledAgain(await world.readyCard(), `The service at ${world.service.url} does not answer: ECONNREFUSED`);
});

test('ready --solo posts no card, so a service that would refuse one changes nothing for it', async () => {
  world = await cardWorld();
  world.service.state.cardAnswers.push([422, { detail: TITLE_DETAIL }]);

  const result = await world.ready('--solo');

  assert.equal(result.ok, true, result.reason);
  assert.equal(world.cardPosts(), 0);
  assert.equal(markedSent(), false);
  assert.equal(world.column(), 'Waiting for owner');
});
