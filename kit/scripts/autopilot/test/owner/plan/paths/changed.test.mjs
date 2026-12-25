import { ISSUE } from '../../merge/step/support.mjs';
import { russianFor } from '../chat/support.mjs';
import { LINE, PATHS, SOURCE, body501, body502, bodyFenced, pathsWorld, recordWith } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { updateState } from '../../../../service/state.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const inPlan = (version, ownerPaths) => ({ ok: true, inPlan: true, plan: 500, version, by: 'chat', ...(ownerPaths ? { ownerPaths } : {}) });
const taskChanged = (by = 1) => ({ ok: true, inPlan: false, reason: 'taskChanged', plan: 500, version: by });

async function assertOutOfThePlan() {
  assert.deepEqual(await world.plan('--task', ISSUE), taskChanged());
  assert.deepEqual(await world.merge(), { ok: false, code: 'taskChanged', reason: 'the Role, Slug or Owner paths line of issue 501 changed after version 1 of its plan was agreed' });
}

const CHANGES = [
  { name: 'kit/.claude/ in place of kit/.claude/skills/', body: body501('kit/.claude/, kit/.github/pr.md'), entries: ['kit/.claude/', 'kit/.github/pr.md'] },
  { name: 'one entry removed', body: body501(PATHS[0]), entries: [PATHS[0]] },
  { name: 'the whole line removed', body: body501(null) },
  { name: 'the line moved into a fenced block', body: bodyFenced() },
];

for (const { name, body, entries } of CHANGES) {
  test(`TC-agreed-owner-paths-08 ${name} takes 501 out of the plan until a new agreement posts version 2`, async () => {
    world = await pathsWorld();
    assert.deepEqual(await world.plan('--task', ISSUE), inPlan(1, PATHS));
    world.setBody(ISSUE, body);

    await assertOutOfThePlan();

    assert.deepEqual(await world.agree(), { ok: true, plan: 500, version: 2, tasks: 2, told: true });
    assert.equal(world.records().length, 2);
    assert.deepEqual(await world.plan('--task', ISSUE), inPlan(2, entries));
  });
}

test('TC-agreed-owner-paths-08 a second line added after the agreement takes 501 out of the plan', async () => {
  world = await pathsWorld();
  world.setBody(ISSUE, `${body501()}\nOwner paths: ${LINE}\n`);

  await assertOutOfThePlan();
});

test('TC-agreed-owner-paths-08 a line added to 502 after the agreement takes 502 out of the plan and leaves 501 in it', async () => {
  world = await pathsWorld();
  world.setBody(502, body502('kit/.claude/rules/'));

  assert.deepEqual(await world.plan('--task', 502), taskChanged());
  assert.deepEqual(await world.plan('--task', ISSUE), inPlan(1, PATHS));
});

test('TC-agreed-owner-paths-08 a record with no paths while 501 has the line answers taskChanged', async () => {
  world = await pathsWorld({ agreed: false });
  world.say(recordWith(''));

  await assertOutOfThePlan();
});

test('TC-agreed-owner-paths-08 a card kept with no paths while 501 has the line records none, and 501 answers taskChanged', async () => {
  world = await pathsWorld({ agreed: false });
  assert.equal((await world.withFile('--propose', russianFor(SOURCE))).ok, true);
  updateState(world.context.stateDir, (data) => {
    for (const task of data.planProposals['500'].tasks) delete task.ownerPaths;
  });

  assert.equal((await world.press()).plansAgreed[0].version, 1);

  assert.ok(!world.records()[0].includes('kit/'), world.records()[0]);
  await assertOutOfThePlan();
});

test('a line swapped, an entry in another letter case or a malformed one takes 501 out of the plan', async () => {
  world = await pathsWorld();
  for (const line of [PATHS.toReversed().join(', '), LINE.replace('skills', 'Skills'), `${LINE},`, LINE.replace('skills/', 'skills/**')]) {
    world.setBody(ISSUE, body501(line));
    assert.deepEqual(await world.plan('--task', ISSUE), taskChanged(), line);
  }
  world.setBody(ISSUE, body501(PATHS.join(' ,\t')).replace(/\n/g, '\r\n'));
  assert.deepEqual(await world.plan('--task', ISSUE), inPlan(1, PATHS));
});
