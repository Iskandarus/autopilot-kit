process.env.TZ = 'Asia/Tashkent';
import { cardWorld, planShown } from './support.mjs';
import { PARENT, planText } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const NOTICE_PLAN_LIMIT = 3500;

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const serviceCalls = () => world.service.state.requests.filter((request) => request !== 'GET /health');

test('a Plan past the limit of a notice reaches the bot whole, in parts in order that each name their place, before the card', async () => {
  world = await cardWorld();
  const plan = planText();
  assert.equal(plan.length, 7475);

  const answer = await world.plan(String(PARENT), '--propose');

  assert.equal(answer.ok, true);
  const notices = world.notices();
  assert.equal(notices.length, 3);
  assert.equal(planShown(notices), plan);
  assert.ok(notices.every((notice) => notice.length - notice.indexOf('\n\n') - 2 <= NOTICE_PLAN_LIMIT));
  assert.deepEqual(serviceCalls().slice(0, 4), ['POST /api/notices', 'POST /api/notices', 'POST /api/notices', 'POST /api/plans']);
});

test('a Plan within the limit goes in one notice that names no part', async () => {
  world = await cardWorld();
  const plan = planText({ Implementation: '- One step.', Limits: '- None.', Decisions: '- None.', 'Trade-offs': '- None.' });
  world.github.issues[PARENT].body = world.github.issues[PARENT].body.replace(planText(), plan);

  assert.equal((await world.plan(String(PARENT), '--propose')).ok, true);

  assert.equal(world.notices().length, 1);
  assert.equal(planShown(world.notices()), plan);
});

test('a part of the Plan the bot did not take sends no card and keeps nothing', async () => {
  world = await cardWorld();
  const service = world.context.service;
  let sent = 0;
  world.context.service = { ...service, notify: (notice) => (++sent === 2 ? Promise.resolve('failed') : service.notify(notice)) };

  const answer = await world.plan(String(PARENT), '--propose');

  assert.deepEqual(answer, { ok: false, reason: "Part 2 of 3 of the plan's text did not reach the bot, so no card was sent: The service did not take the notice." });
  assert.deepEqual(serviceCalls(), ['POST /api/notices']);
  assert.deepEqual(world.service.state.plans, []);
  assert.equal(world.kept(), undefined);
});
