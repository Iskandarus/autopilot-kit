process.env.TZ = 'Asia/Tashkent';
import { D1, PARENT, planText, planWorld, recordOfVersion1, sha256 } from './support.mjs';
import { agreeInChat } from './chat/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const agree = () => agreeInChat(world.plan);

test('TC-feature-plan-in-chat-05 agreeing again with nothing changed posts no second comment and tells the bot again', async () => {
  world = await planWorld();
  await agree();

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, version: 1, again: true });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.equal(world.notices().length, 6);
  assert.deepEqual(world.notices().slice(3), world.notices().slice(0, 3));
});

test('TC-feature-plan-in-chat-05 the rerun with nothing changed sends the notices the service refused the first time', async () => {
  world = await planWorld();
  world.service.state.unanswered.add('POST /api/notices');
  assert.equal((await agree()).told, false);
  world.service.state.unanswered.clear();

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, version: 1, again: true });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.equal(world.notices().length, 3);
});

test('a rerun whose notice the service refuses again answers told false with the reason, and posts no second comment', async () => {
  world = await planWorld();
  world.service.state.unanswered.add('POST /api/notices');
  await agree();

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, version: 1, again: true, told: false, toldReason: 'The service did not take the notice.' });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.deepEqual(world.service.state.requests, ['POST /api/notices', 'POST /api/notices']);
});

test('TC-feature-plan-in-chat-05 after 502 is unlinked, version 2 holds only 501 and 502 is not in the plan', async () => {
  world = await planWorld();
  await agree();
  assert.equal((await steps.subissue(world.context, [String(PARENT), '502', '--remove'])).ok, true);

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, plan: 500, version: 2, tasks: 1, told: true });
  assert.deepEqual(world.posted(), [recordOfVersion1(), [
    'Plan agreed: version 2',
    'By: the owner in the chat',
    'At: 2026-12-21 14:30 (09:30 UTC)',
    `Plan: ${sha256(planText())}`,
    `Task: 501 core/x-one ${sha256(D1)}`,
  ].join('\n')]);
  assert.deepEqual(await world.plan('--task', '502'), { ok: true, inPlan: false, reason: 'notInPlan', plan: 500, version: 2 });
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 2, by: 'chat' });
});

test('TC-feature-plan-in-chat-05 a notice the service refuses with 503 still leaves the comment posted', async () => {
  world = await planWorld();
  world.service.state.unanswered.add('POST /api/notices');

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: false, toldReason: 'The service did not take the notice.' });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.deepEqual(world.service.state.requests, ['POST /api/notices']);
});
