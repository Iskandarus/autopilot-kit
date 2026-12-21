import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FOUR } from '../head/support.mjs';
import { PR } from '../support.mjs';
import { cardOf, cardWorld } from './support.mjs';

const READS_BEFORE_GATES = 1;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const laterHeads = [
  { name: 'feed000', head: 'feed000' },
  { name: '40 upper-case A', head: 'A'.repeat(40) },
];

for (const { name, head } of laterHeads) {
  test(`ready posts no card when a later read of the pull request gives a head that is not a 40-character lowercase commit: ${name}`, async () => {
    world = await cardWorld();
    const checked = world.head;
    world.showLate(checked, head, READS_BEFORE_GATES);

    const result = await world.readyCard();

    assert.deepEqual(result, { ok: false, reason: `The checks passed, but GitHub shows ${head} as the head of pull request #${PR}, which is not a 40-character lowercase commit, so nothing went to the owner and the card is not marked sent: tell the owner.` });
    assert.equal(world.cardPosts(), 0);
    assert.deepEqual(world.service.state.cards, []);
    assert.equal(world.column(), 'In progress');
    world.showLate(checked, checked, 0);
    world.forget();

    const again = await world.readyCard();

    assert.deepEqual(again, { ok: true });
    assert.deepEqual(world.ran(), FOUR);
    assert.equal(world.cardPosts(), 1);
    assert.deepEqual(world.service.state.cards, [cardOf(checked)]);
  });
}
