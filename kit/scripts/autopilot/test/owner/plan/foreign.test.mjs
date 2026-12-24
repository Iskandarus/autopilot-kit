process.env.TZ = 'Asia/Tashkent';
import { PARENT, planWorld, recordOfVersion1 } from './support.mjs';
import { agreeInChat } from './chat/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const NO_PLAN = { ok: true, inPlan: false, reason: 'noPlan' };

async function agreedWorld() {
  world = await planWorld();
  assert.equal((await agreeInChat(world.plan)).version, 1);
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
}

test('TC-feature-plan-in-chat-06 a sub-issue 502 of other/repo is refused naming it, with no comment and no notice', async () => {
  world = await planWorld();
  world.github.linkRepositories = { 502: 'other/repo' };

  const answer = await world.plan(String(PARENT), '--agreed-in-chat');

  assert.deepEqual(answer, { ok: false, reason: 'Issue 500 has the sub-issue 502 of other/repo: a plan holds tasks of this repository only' });
  assert.deepEqual(world.posted(), []);
  assert.deepEqual(world.notices(), []);
  assert.deepEqual(world.service.state.requests, []);
});

test('TC-feature-plan-in-chat-06 501 whose parent is 500 of other/repo is in no plan, though this repository\'s 500 holds a record listing 501', async () => {
  await agreedWorld();
  world.github.linkRepositories = { [PARENT]: 'other/repo' };

  assert.deepEqual(await world.plan('--task', '501'), NO_PLAN);
});

test('TC-feature-plan-in-chat-06 an unlink event of 501 that names a parent in another repository answers noPlan', async () => {
  await agreedWorld();
  world.github.linkRepositories = { [PARENT]: 'other/repo' };
  assert.equal((await steps.subissue(world.context, [String(PARENT), '501', '--remove'])).ok, true);
  assert.deepEqual(world.github.lists['issues/501/timeline'].map((event) => event.parent_issue), [{ number: PARENT, repository: { full_name: 'other/repo' } }]);

  assert.deepEqual(await world.plan('--task', '501'), NO_PLAN);
});

test('an unlink event of 501 that names this repository\'s 500 answers notInPlan with the newest version', async () => {
  await agreedWorld();
  assert.equal((await steps.subissue(world.context, [String(PARENT), '501', '--remove'])).ok, true);

  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'notInPlan', plan: 500, version: 1 });
});
