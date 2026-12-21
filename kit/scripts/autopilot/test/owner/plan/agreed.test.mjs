process.env.TZ = 'Asia/Tashkent';
import { D1, D2, PARENT, PLAN_PARTS, parentBody, planText, planWorld, sha256 } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';

const LINK = 'https://github.com/owner/repo/issues/500';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const noticeOf = (plan) => text('planAgreedInChat', { link: LINK, title: 'Feature X', version: 1, tasks: 2, plan });

test('TC-feature-plan-in-chat-01 the agreement in the chat posts one record of six lines and tells the bot with the plan cut past 3,500 characters', async () => {
  world = await planWorld();
  const plan = planText();

  const answer = await world.plan(String(PARENT), '--agreed-in-chat');

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: true });
  assert.deepEqual(world.posted(), [[
    'Plan agreed: version 1',
    'By: the owner in the chat',
    'At: 2026-12-21 14:30 (09:30 UTC)',
    `Plan: ${sha256(plan)}`,
    `Task: 501 core/x-one ${sha256(D1)}`,
    `Task: 502 docs/x-docs ${sha256(D2)}`,
  ].join('\n')]);
  assert.deepEqual(world.service.state.requests.filter((request) => request === 'POST /api/notices'), ['POST /api/notices']);
  assert.ok(plan.length > 3500, `${plan.length} characters`);
  assert.deepEqual(world.notices(), [noticeOf(`${plan.slice(0, 3500)}...`)]);
  assert.ok(world.notices()[0].startsWith(`${LINK}\n`));
});

test('TC-feature-plan-in-chat-01 a plan of exactly 3,500 characters goes to the bot whole', async () => {
  const filler = planText({ ...PLAN_PARTS, Implementation: '' }).length;
  const plan = planText({ ...PLAN_PARTS, Implementation: 'x'.repeat(3500 - filler) });
  world = await planWorld({ issues: { [PARENT]: { state: 'OPEN', labels: [], title: 'Feature X', body: parentBody(plan) } } });

  const answer = await world.plan(String(PARENT), '--agreed-in-chat');

  assert.equal(plan.length, 3500);
  assert.equal(answer.told, true);
  assert.deepEqual(world.notices(), [noticeOf(plan)]);
});
