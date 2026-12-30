import { bodyFor, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parentBody } from '../../owner/plan/support.mjs';

const marked = (state) => (state === 'open' ? { code: 'noPlan', state } : { code: 'noPlan', state, plan: 620 });

async function cardOf620() {
  const world = await planWorld({ tasks: [[621, { parent: 620 }]] });
  assert.equal((await world.propose(620)).ok, true);
  const markNow = async () => rowOf(await world.next(), 621).unplanned;
  return { ...world, markNow, setBody: (number, body) => { world.github.issues[number].body = body; } };
}

test('TC-plan-marks-in-next-05 the mark of 621 follows the card of 620: declined, edited, proposed again and agreed', async () => {
  const world = await cardOf620();

  world.decline(620);
  const declined = await world.next();
  assert.deepEqual(declined.plansDeclined, [{ plan: 620 }]);
  assert.deepEqual(rowOf(declined, 621).unplanned, marked('declined'));
  assert.equal('toPlan' in declined, false);
  assert.deepEqual(await world.markNow(), marked('declined'));

  world.setBody(621, bodyFor(621, { doneWhen: '- [ ] AC1: another end.' }));
  const edited = await world.next();
  assert.deepEqual(rowOf(edited, 621).unplanned, marked('open'));
  assert.deepEqual(edited.toPlan, [{ issue: 621, code: 'noPlan', parent: 620 }]);

  await world.propose(620);
  assert.deepEqual(await world.markNow(), marked('proposed'));

  world.agree(620);
  const agreed = await world.next();
  assert.deepEqual(agreed.plansAgreed, [{ plan: 620, version: 1, serviceVersion: 1 }]);
  assert.equal('unplanned' in rowOf(agreed, 621), false);
});

const EDITS = [
  ['the Plan of 620', 620, parentBody().replace('60 changed lines', '70 changed lines')],
  ['the Slug line of 621', 621, bodyFor(621, { slug: 'other' })],
];

for (const [name, number, body] of EDITS) {
  test(`a waiting card says nothing of a task after an edit of ${name}, and again once it is taken back`, async () => {
    const world = await cardOf620();
    const shown = world.github.issues[number].body;
    assert.notEqual(body, shown);

    world.setBody(number, body);
    assert.deepEqual(await world.markNow(), marked('open'));

    world.setBody(number, shown);
    assert.deepEqual(await world.markNow(), marked('proposed'));
  });
}

test('a declined text put back after another card was proposed is not declined any more', async () => {
  const world = await cardOf620();
  const first = world.github.issues[621].body;
  world.decline(620);
  await world.next();
  world.setBody(621, bodyFor(621, { doneWhen: '- [ ] AC1: another end.' }));
  await world.propose(620);

  world.setBody(621, first);

  assert.deepEqual(await world.markNow(), marked('open'));
});

test('a task linked to the parent after its card was sent was not shown on it', async () => {
  const world = await planWorld({ tasks: [[621, { parent: 620 }], [622, {}]] });
  await world.propose(620);
  world.github.parents[622] = 620;

  assert.deepEqual(rowOf(await world.next(), 622).unplanned, marked('open'));
});
