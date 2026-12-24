process.env.TZ = 'Asia/Tashkent';
import { T1, T2, W1, W2, cardWorld, carriedText, planShown, russianText } from './support.mjs';
import { D1, D2, PARENT, planText, sha256 } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const serviceCalls = () => world.service.state.requests.filter((request) => request !== 'GET /health');

test('TC-plan-agreement-card-01 plan 500 --propose sends the plan text in Russian in notices, then the card with no milestone, and keeps the hashes of the English texts and of the card', async () => {
  world = await cardWorld();

  const answer = await world.propose();

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, card: 1 });
  assert.deepEqual(serviceCalls(), ['POST /api/notices', 'POST /api/notices', 'POST /api/notices', 'POST /api/plans', 'GET /api/plans/500']);
  assert.equal(planShown(world.notices()), carriedText(russianText(await world.source())));
  assert.deepEqual(world.service.state.plans, [{
    plan: 500,
    tasks: [{ issue: 501, role: 'core', slug: 'x-one', doneWhen: `${T1}\n${W1}` }, { issue: 502, role: 'docs', slug: 'x-docs', doneWhen: `${T2}\n${W2}` }],
  }]);
  assert.deepEqual(world.kept(), { 500: { version: 1, plan: sha256(planText()), tasks: [{ number: 501, role: 'core', slug: 'x-one', hash: sha256(D1), shown: sha256(`${T1}\n${W1}`) }, { number: 502, role: 'docs', slug: 'x-docs', hash: sha256(D2), shown: sha256(`${T2}\n${W2}`) }] } });
  assert.deepEqual(world.posted(), []);
});

test('the card carries the title of the parent\'s milestone', async () => {
  world = await cardWorld();
  world.github.milestones = [{ number: 3, title: 'v14' }];
  world.github.issues[PARENT].milestone = 3;

  assert.equal((await world.propose()).ok, true);

  assert.equal(world.service.state.plans[0].milestone, 'v14');
});

test('TC-plan-card-no-milestone-01 a parent with no milestone sends a plan with no key milestone, and Agree on its card posts the record as before', async () => {
  world = await cardWorld();

  const answer = await world.propose();
  world.agree();
  const next = await world.next();

  assert.equal(answer.ok, true);
  assert.deepEqual(Object.keys(world.service.state.plans[0]), ['plan', 'tasks']);
  assert.deepEqual(next.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1 }]);
  assert.deepEqual(world.posted(), [['Plan agreed: version 1', 'By: the owner in the bot, version 1 of the service', 'At: 2026-12-21 14:30 (09:30 UTC)', `Plan: ${sha256(planText())}`, `Task: 501 core/x-one ${sha256(D1)}`, `Task: 502 docs/x-docs ${sha256(D2)}`].join('\n')]);
});

for (const [name, title, sent] of [
  ['sends the milestone v14', 'v14', { milestone: 'v14' }],
  ['cuts a title over 50 characters', `${'v'.repeat(50)} and more`, { milestone: 'v'.repeat(50) }],
  ['sends no milestone for a title of spaces alone', '   ', {}],
]) {
  test(`TC-plan-card-no-milestone-02 a propose ${name}`, async () => {
    world = await cardWorld();
    world.github.milestones = [{ number: 3, title }];
    world.github.issues[PARENT].milestone = 3;

    assert.equal((await world.propose()).ok, true);

    const { plan, tasks, ...rest } = world.service.state.plans[0];
    assert.deepEqual(rest, sent);
  });
}

test('TC-plan-agreement-card-05 a service that answers 404 on /api/plans is refused with the way to agree in the chat, and no plan hash is kept', async () => {
  world = await cardWorld();
  world.service.state.plansRoute = false;

  const answer = await world.propose();

  assert.deepEqual(answer, { ok: false, reason: 'The service does not take plans yet: agree the plan in the chat with plan 500 --agreed-in-chat.' });
  assert.equal(world.kept(), undefined);
  assert.deepEqual(world.posted(), []);
});

test('TC-plan-agreement-card-05 a 422 naming tasks[1].doneWhen is refused with that name, and no plan hash is kept', async () => {
  world = await cardWorld();
  world.service.state.planAnswers.push([422, { detail: 'tasks[1].doneWhen: String should have at most 3000 characters' }]);

  const answer = await world.propose();

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /^POST \/api\/plans answered 422: tasks\[1\]\.doneWhen: /);
  assert.equal(world.kept(), undefined);
  assert.deepEqual(world.service.state.plans, []);
});

test('a plan whose text the bot did not take sends no card and keeps nothing', async () => {
  world = await cardWorld();
  world.service.state.noticesRoute = false;

  const answer = await world.propose();

  assert.deepEqual(answer, { ok: false, reason: "Part 1 of 3 of the plan's text did not reach the bot, so no card was sent: The service has no /api/notices yet." });
  assert.deepEqual(serviceCalls(), ['POST /api/notices']);
  assert.equal(world.kept(), undefined);
});
