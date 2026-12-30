import { NEXT_ON, NO_CASES, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSkill } from '../../release/skill/layout/support.mjs';

const proposed = (world) => world.propose(620);

async function declined(world) {
  await world.propose(620);
  world.decline(620);
}

const STATES = [
  { name: 'open with no cases', task: [601, { parts: NO_CASES }], action: ['plan', 'lead'], reason: /^it is in no plan the owner agreed$/ },
  { name: 'open with no Files / modules', task: [601, { parts: { files: null } }], action: ['plan', 'lead'], reason: /no plan/ },
  { name: 'open after its Done when changed', task: [501, { parent: 500, parts: { doneWhen: 'Another end.' } }], action: ['plan', 'lead'], reason: /^its Done when changed after version 1 of plan 500 was agreed$/ },
  { name: 'proposed with no cases', task: [621, { parent: 620, parts: NO_CASES }], prepare: proposed, action: ['design', 'test-designer'], reason: /no test cases/ },
  { name: 'proposed with cases and a slug', task: [621, { parent: 620 }], prepare: proposed, action: ['wait', 'owner'], reason: /\b620\b/ },
  { name: 'declined', task: [621, { parent: 620 }], prepare: declined, action: ['lead', 'lead'], reason: /\b620\b/ },
  { name: 'open beside an open blocker', task: [601, {}], blockers: { 601: [[8199, 'open']] }, action: ['block', 'lead'], reason: /8199/ },
  { name: 'open with its sub-issues as the only criterion', task: [601, { parts: { doneWhen: '- Every sub-issue is closed.' } }], action: ['plan', 'lead'], reason: /^its only criterion names its sub-issues$/ },
  { name: 'agreed', task: [501, { parent: 500 }], action: ['begin', 'core'], reason: /nothing stands in its way/ },
];

for (const { name, task, prepare = () => {}, blockers = {}, action, reason } of STATES) {
  test(`TC-plan-marks-in-next-04 the action of a row ${name} is ${action[0]}, by ${action[1]}`, async () => {
    const world = await planWorld({ flow: NEXT_ON, tasks: [task], agreed: { 500: [501, 502] }, blockers });
    await prepare(world);

    const answer = await world.next();

    assert.equal(answer.places.free, 3);
    const { action: named } = rowOf(answer, task[0]);
    assert.deepEqual([named.name, named.by], action);
    assert.match(named.reason, reason);
  });
}

test('TC-plan-marks-in-next-04 actions.md lists plan', () => {
  assert.match(readSkill('references/next/actions.md'), /^- `plan`: \S/m);
});
