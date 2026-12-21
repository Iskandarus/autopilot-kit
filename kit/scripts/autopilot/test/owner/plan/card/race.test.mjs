process.env.TZ = 'Asia/Tashkent';
import { cardWorld } from './support.mjs';
import { D1, D2, PARENT, PLAN_PARTS, parentBody, planText, sha256 } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const serviceCalls = () => world.service.state.requests.filter((request) => request !== 'GET /health');

const recordOf = (plan, serviceVersion) => [
  'Plan agreed: version 1',
  `By: the owner in the bot, version ${serviceVersion} of the service`,
  'At: 2026-12-21 14:30 (09:30 UTC)',
  `Plan: ${plan}`,
  `Task: 501 core/x-one ${sha256(D1)}`,
  `Task: 502 docs/x-docs ${sha256(D2)}`,
].join('\n');

function serviceWith(overrides) {
  const service = world.context.service;
  world.context.service = { ...service, ...overrides(service) };
  return () => { world.context.service = service; };
}

async function proposedWithEditedPlan() {
  world = await cardWorld();
  assert.equal((await world.plan(String(PARENT), '--propose')).ok, true);
  const edited = planText({ ...PLAN_PARTS, Limits: PLAN_PARTS.Limits.replace('60', 'sixty') });
  world.github.issues[PARENT].body = parentBody(edited);
  return edited;
}

test('a press on an older card that takes the version a newer card answered while it was sent records nothing, and the press on the newer card records the Plan its notices showed', async () => {
  const edited = await proposedWithEditedPlan();
  const restore = serviceWith((service) => ({ postPlan: async (body) => {
    const answer = await service.postPlan(body);
    world.agree(1);
    return answer;
  } }));

  const proposed = await world.plan(String(PARENT), '--propose');
  restore();
  const older = await world.next();
  world.agree(2);
  const newer = await world.next();

  assert.deepEqual(older.plansAgreed, [{ plan: 500, serviceVersion: 1, recorded: false, reason: 'No card of version 1 of plan 500 was proposed from here: propose it again with plan 500 --propose.' }]);
  assert.deepEqual(newer.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 2 }]);
  assert.deepEqual(world.posted(), [recordOf(sha256(edited), 2)]);
  assert.deepEqual(proposed, { ok: true, plan: 500, version: 2, card: 2 });
});

test('the card is bound to one past the newest agreed version, read after the service answered the card', async () => {
  world = await cardWorld();

  await world.plan(String(PARENT), '--propose');

  assert.deepEqual(serviceCalls().slice(-2), ['POST /api/plans', 'GET /api/plans/500']);
  assert.equal(world.kept()[PARENT].version, 1);
});

test('a card sent when the service did not say which version it agreed last keeps nothing, so no press on it is recorded', async () => {
  await proposedWithEditedPlan();
  serviceWith((service) => ({ readPlan: (plan, version) => (version === undefined ? Promise.reject(Object.assign(new Error('GET /api/plans/500 answered 500: down'), { status: 500 })) : service.readPlan(plan, version)) }));

  const answer = await world.plan(String(PARENT), '--propose');
  world.agree(1);
  const press = await world.next();

  assert.deepEqual(answer, { ok: false, reason: 'The card of plan 500 was sent, but the service did not say which version it agreed last, so a press on the card will not be recorded: propose it again with plan 500 --propose.' });
  assert.equal(world.kept(), undefined);
  assert.equal(press.plansAgreed[0].recorded, false);
  assert.deepEqual(world.posted(), []);
});

test('a propose whose card the service did not take forgets the card kept before it, so a press records nothing', async () => {
  await proposedWithEditedPlan();
  world.service.state.planAnswers.push([502, { detail: 'Telegram did not take the plan: refused by the test' }]);

  const answer = await world.plan(String(PARENT), '--propose');
  world.agree(1);
  const press = await world.next();

  assert.equal(answer.ok, false);
  assert.equal(world.kept(), undefined);
  assert.equal(press.plansAgreed[0].recorded, false);
  assert.deepEqual(world.posted(), []);
});
