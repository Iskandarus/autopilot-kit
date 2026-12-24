process.env.TZ = 'Asia/Tashkent';
import { W1, cardWorld } from '../support.mjs';
import { D1, D2, planText, sha256, taskBody } from '../../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const RECORD = [
  'Plan agreed: version 1',
  'By: the owner in the bot, version 1 of the service',
  'At: 2026-12-21 14:30 (09:30 UTC)',
  `Plan: ${sha256(planText())}`,
  `Task: 501 core/x-one ${sha256(D1)}`,
  `Task: 502 docs/x-docs ${sha256(D2)}`,
].join('\n');
const AGREED = [{ plan: 500, version: 1, serviceVersion: 1 }];
const CORRECTED = { tasks: { 501: { doneWhen: `${W1}\n- [ ] AC3: \u0431\u044b\u0441\u0442\u0440\u043e.` } } };

test('TC-plan-in-russian-04 an Agree on the Russian card posts the record of the English texts, and plan --task answers by them', async () => {
  world = await cardWorld();
  assert.equal((await world.propose()).ok, true);
  world.agree();

  const answer = await world.next();

  assert.deepEqual(answer.plansAgreed, AGREED);
  assert.deepEqual(world.posted(), [RECORD]);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'bot' });
  world.github.issues[501].body = taskBody({ role: 'core', slug: 'x-one', doneWhen: `${D1}\n- [ ] AC3: the first part is fast.` });
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'criteriaChanged', plan: 500, version: 1 });
});

async function proposedTwice() {
  world = await cardWorld();
  assert.deepEqual(await world.propose(), { ok: true, plan: 500, version: 1, card: 1 });
  const first = world.notices().length;
  assert.deepEqual(await world.propose(CORRECTED), { ok: true, plan: 500, version: 1, card: 2 });
  assert.equal(world.notices().length, 2 * first);
  assert.deepEqual(world.posted(), []);
}

test('TC-plan-in-russian-05 after a second propose with a corrected text, the tasks of the first card record nothing', async () => {
  await proposedTwice();
  world.agree(1, world.service.state.plans[0]);

  const answer = await world.next();

  assert.deepEqual(answer.plansAgreed, [{ plan: 500, serviceVersion: 1, recorded: false, reason: 'The tasks the service agreed are not the ones the card of plan 500 showed: propose it again with plan 500 --propose.' }]);
  assert.deepEqual(world.posted(), []);
});

test('TC-plan-in-russian-05 after a second propose with a corrected text, the tasks of the second card post the record', async () => {
  await proposedTwice();
  world.agree(1);

  assert.deepEqual((await world.next()).plansAgreed, AGREED);
  assert.deepEqual(world.posted(), [RECORD]);
});

test('TC-plan-in-russian-05 a card kept before the update, with no hash of its shown text, is compared by the English hash and recorded', async () => {
  world = await cardWorld();
  await world.propose();
  const state = JSON.parse(readFileSync(world.stateFile, 'utf8'));
  for (const task of state.planProposals[500].tasks) delete task.shown;
  writeFileSync(world.stateFile, JSON.stringify(state));
  const card = world.service.state.plans[0];
  world.agree(1, { ...card, tasks: card.tasks.map((task, index) => ({ ...task, doneWhen: [D1, D2][index] })) });

  assert.deepEqual((await world.next()).plansAgreed, AGREED);
  assert.deepEqual(world.posted(), [RECORD]);
});
