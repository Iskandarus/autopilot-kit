import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { cardWrites } from '../../../support/board/card-writes.mjs';
import { BRANCH, ISSUE, ON_GITHUB, PR, mergedPull } from '../../merged-on-github/support.mjs';
import { ANSWER_WORDS, SENT_BACK_WORDS, WORDS, archivedWorld, assertBack, sendBack } from './support.mjs';

const NEXT_PR = PR + 1;
const NOT_BROUGHT_BACK = new RegExp(`issue ${ISSUE} is archived and was not brought back`);

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const answerPress = (built) => built.service.addEvent('answer', { issue: ISSUE, data: { kind: 'text', option: null, text: WORDS } });

const REFUSALS = [
  { name: 'the unarchive refused', kind: 'send_back', press: sendBack, words: SENT_BACK_WORDS, refuse: (github) => { github.unarchiveRefusal = 'refused by the test: unarchive'; }, lift: (github) => { github.unarchiveRefusal = null; }, reason: NOT_BROUGHT_BACK },
  { name: 'the GraphQL limit spent', kind: 'send_back', press: sendBack, words: SENT_BACK_WORDS, refuse: (github) => { github.limitOut = true; }, lift: (github) => { github.limitOut = false; }, reason: new RegExp(`issue ${ISSUE}`) },
  { name: 'the unarchive refused on an answer press', kind: 'answer', press: answerPress, words: ANSWER_WORDS, refuse: (github) => { github.unarchiveRefusal = 'refused by the test: unarchive'; }, lift: (github) => { github.unarchiveRefusal = null; }, reason: NOT_BROUGHT_BACK },
];

for (const { name, kind, press, words, refuse, lift, reason: expected } of REFUSALS) {
  test(`TC-archived-card-comes-back-04 ${name} leaves the event with the words on the issue once and the card archived, and the next next brings it back`, async () => {
    world = await archivedWorld({ asked: kind === 'answer' });
    const event = press(world);
    refuse(world.github);

    const failed = await world.next();

    const [{ reason, ...entry }, ...others] = failed.failed;
    assert.deepEqual([entry, others], [{ id: event.id, kind, issue: ISSUE }, []]);
    assert.match(reason, expected);
    assert.equal(world.acked(event), false);
    assert.deepEqual(world.comments().filter((text) => text === words), [words]);
    if (kind === 'send_back') assert.deepEqual(world.issue(), ['OPEN', ['reopened']]);
    assert.deepEqual([world.archived(), world.card()[0]], [true, 'Waiting for owner']);
    assert.deepEqual(cardWrites(world.github.commands), []);

    lift(world.github);
    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assertBack(world, event);
    assert.deepEqual(world.comments().filter((text) => text === words), [words]);
  });
}

test('TC-archived-card-comes-back-05 a Send back on an archived card is carried out at once, so a later merge on GitHub ends the task and is not reopened', async () => {
  world = await archivedWorld();
  const event = sendBack(world);

  const first = await world.next();

  assert.deepEqual(first.failed, []);
  assert.equal(world.acked(event), true);

  assert.equal((await steps.begin(world.context, [String(ISSUE), BRANCH])).ok, true);
  world.github.pulls[PR].state = 'CLOSED';
  world.github.pulls[NEXT_PR] = mergedPull();
  world.github.issues[ISSUE].state = 'CLOSED';

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...ON_GITHUB, pr: NEXT_PR }]);
  assert.deepEqual(result.failed, []);
  assert.equal(world.github.issues[ISSUE].state, 'CLOSED');
  assert.deepEqual(world.comments().filter((text) => text === SENT_BACK_WORDS), [SENT_BACK_WORDS]);
  assert.equal(world.row(), null);
  assert.deepEqual(world.service.state.events.filter(({ kind, acked }) => kind === 'send_back' && !acked), []);
});
