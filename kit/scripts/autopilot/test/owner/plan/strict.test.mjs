process.env.TZ = 'Asia/Tashkent';
import { planWorld, recordOfVersion1 } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const NO_PLAN = { ok: true, inPlan: false, reason: 'noPlan' };

const EXAMPLES = [
  { name: 'the six fixed lines posted by another account', comment: () => [recordOfVersion1(), { author: 'someone-else', association: 'COLLABORATOR' }] },
  { name: 'the own comment edited after posting', comment: () => [recordOfVersion1(), { editedAt: '2026-12-15T10:00:01Z' }] },
  { name: 'a longer own comment that quotes the six lines', comment: () => [`The owner agreed in the chat:\n\n${recordOfVersion1()}\n\nThe session merges the tasks.`] },
];

const NOT_THE_FORM = [
  { name: 'the six lines with a line end after the last', comment: () => [`${recordOfVersion1()}\n`] },
  { name: 'the six lines with CRLF line ends', comment: () => [recordOfVersion1().replace(/\n/g, '\r\n')] },
  { name: 'the six lines with the tasks out of order', comment: () => [recordOfVersion1().split('\n').toSpliced(4, 2, ...recordOfVersion1().split('\n').slice(4).reverse()).join('\n')] },
  { name: 'the six lines agreed by somebody else', comment: () => [recordOfVersion1().replace('By: the owner in the chat', 'By: the reviewer')] },
];

test('TC-feature-plan-in-chat-04 the six fixed lines posted unedited by the signed-in account count', async () => {
  world = await planWorld();
  world.say(recordOfVersion1());

  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat' });
});

for (const example of EXAMPLES) {
  test(`TC-feature-plan-in-chat-04 ${example.name} is no agreement: plan --task 501 answers noPlan`, async () => {
    world = await planWorld();
    world.say(...example.comment());

    assert.deepEqual(await world.plan('--task', '501'), NO_PLAN);
  });
}

for (const example of NOT_THE_FORM) {
  test(`a comment of ${example.name} is not the fixed form, so plan --task 501 answers noPlan`, async () => {
    world = await planWorld();
    world.say(...example.comment());

    assert.deepEqual(await world.plan('--task', '501'), NO_PLAN);
  });
}

test('a signed-in account that cannot be read fails the answer instead of counting any comment', async () => {
  world = await planWorld();
  world.say(recordOfVersion1());
  world.github.restFailures['gh api user'] = ['gh: Bad credentials (HTTP 401)'];

  const answer = await world.plan('--task', '501');

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /Bad credentials/);
});
