process.env.TZ = 'Asia/Tashkent';
import { cardWorld } from './support.mjs';
import { D1, D2, PARENT, planText, sha256, taskBody } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';

const LINK = 'https://github.com/owner/repo/issues/500';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const serviceCalls = () => world.service.state.requests.filter((request) => request !== 'GET /health');

test('TC-plan-agreement-card-01 plan 500 --propose sends the plan text as a notice, then the card with milestone none, and keeps the hash of the Plan it showed', async () => {
  world = await cardWorld();
  const plan = planText();

  const answer = await world.plan(String(PARENT), '--propose');

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, card: 1 });
  assert.deepEqual(serviceCalls(), ['POST /api/notices', 'POST /api/plans']);
  assert.deepEqual(world.notices(), [text('planProposed', { link: LINK, title: 'Feature X', tasks: 2, plan: `${plan.slice(0, 3500)}...` })]);
  assert.deepEqual(world.service.state.plans, [{
    plan: 500,
    milestone: 'none',
    tasks: [{ issue: 501, role: 'core', slug: 'x-one', doneWhen: D1 }, { issue: 502, role: 'docs', slug: 'x-docs', doneWhen: D2 }],
  }]);
  assert.deepEqual(world.kept(), { 500: { version: 1, plan: sha256(plan), tasks: [{ number: 501, role: 'core', slug: 'x-one', hash: sha256(D1) }, { number: 502, role: 'docs', slug: 'x-docs', hash: sha256(D2) }] } });
  assert.deepEqual(world.posted(), []);
});

test('the card carries the title of the parent\'s milestone', async () => {
  world = await cardWorld();
  world.github.milestones = [{ number: 3, title: 'v14' }];
  world.github.issues[PARENT].milestone = 3;

  assert.equal((await world.plan(String(PARENT), '--propose')).ok, true);

  assert.equal(world.service.state.plans[0].milestone, 'v14');
});

test('TC-plan-agreement-card-05 a service that answers 404 on /api/plans is refused with the way to agree in the chat, and no plan hash is kept', async () => {
  world = await cardWorld();
  world.service.state.plansRoute = false;

  const answer = await world.plan(String(PARENT), '--propose');

  assert.deepEqual(answer, { ok: false, reason: 'The service does not take plans yet: agree the plan in the chat with plan 500 --agreed-in-chat.' });
  assert.equal(world.kept(), undefined);
  assert.deepEqual(world.posted(), []);
});

test('TC-plan-agreement-card-05 a 422 naming tasks[1].doneWhen is refused with that name, and no plan hash is kept', async () => {
  world = await cardWorld({ issues: { 502: { state: 'OPEN', labels: [], title: 'X docs', body: taskBody({ role: 'docs', slug: 'x-docs', doneWhen: `- [ ] AC1: ${'x'.repeat(3000)}` }) } } });

  const answer = await world.plan(String(PARENT), '--propose');

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /^POST \/api\/plans answered 422: tasks\[1\]\.doneWhen: /);
  assert.equal(world.kept(), undefined);
  assert.deepEqual(world.service.state.plans, []);
});

test('a plan whose text the bot did not take sends no card and keeps nothing', async () => {
  world = await cardWorld();
  world.service.state.noticesRoute = false;

  const answer = await world.plan(String(PARENT), '--propose');

  assert.deepEqual(answer, { ok: false, reason: "The plan's text did not reach the bot, so no card was sent: The service has no /api/notices yet." });
  assert.deepEqual(serviceCalls(), ['POST /api/notices']);
  assert.equal(world.kept(), undefined);
});
