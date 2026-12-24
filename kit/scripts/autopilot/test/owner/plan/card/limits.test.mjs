process.env.TZ = 'Asia/Tashkent';
import { T2, W2, cardWorld } from './support.mjs';
import { D1, D2, PARENT, planText, sha256, taskBody } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const serviceCalls = () => world.service.state.requests.filter((request) => request !== 'GET /health');

test('a Russian Done when past the 3000 characters a card takes is refused naming tasks[1].doneWhen before any notice goes to the bot', async () => {
  world = await cardWorld();

  const answer = await world.propose({ tasks: { 502: { doneWhen: `${W2}${'x'.repeat(3000)}` } } });

  assert.deepEqual(answer, {
    ok: false,
    reason: `The service would refuse the card, so nothing was sent: tasks[1].doneWhen: the title and Done when of 502 in Russian have ${T2.length + 1 + W2.length + 3000} characters, and a card takes 1 to 3000.`,
    source: { plan: sha256(planText()), tasks: { 501: sha256(D1), 502: sha256(D2) } },
  });
  assert.deepEqual(serviceCalls(), []);
  assert.equal(world.kept(), undefined);
});

test('an English Done when past 3000 characters goes to the bot when its Russian text fits the card', async () => {
  world = await cardWorld({ issues: { 502: { state: 'OPEN', labels: [], title: 'X docs', body: taskBody({ role: 'docs', slug: 'x-docs', doneWhen: `- [ ] AC1: ${'x'.repeat(3000)}` }) } } });

  assert.deepEqual(await world.propose(), { ok: true, plan: 500, version: 1, card: 1 });
});

test('a plan of 21 tasks is refused naming tasks before any notice goes to the bot', async () => {
  const numbers = Array.from({ length: 21 }, (_, at) => 501 + at);
  const issues = Object.fromEntries(numbers.map((number) => [number, { state: 'OPEN', labels: [], title: `Task ${number}`, body: taskBody({ role: 'core', slug: `x-${number}`, doneWhen: D1 }) }]));
  world = await cardWorld({ issues, parents: Object.fromEntries(numbers.map((number) => [number, PARENT])) });

  const answer = await world.plan(String(PARENT), '--propose');

  assert.deepEqual(answer, { ok: false, reason: 'The service would refuse the card, so nothing was sent: tasks: the plan has 21 tasks, and a card takes at most 20.' });
  assert.deepEqual(serviceCalls(), []);
  assert.equal(world.kept(), undefined);
});
