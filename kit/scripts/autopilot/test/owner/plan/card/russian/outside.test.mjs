process.env.TZ = 'Asia/Tashkent';
import { cardWorld, fileOf, russianText } from '../support.mjs';
import { D1, D2, PARENT, PLAN_PARTS, parentBody, planText, sha256 } from '../../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const sourceOf = (plan) => ({ plan: sha256(plan), tasks: { 501: sha256(D1), 502: sha256(D2) } });
const outside = (named) => `The plan of issue 500 has text outside its four parts, so nothing was sent: ${named}. Move it into a part, as the bot shows the owner only one text for each of Implementation, Limits, Decisions, Trade-offs.`;
const RISKS = '### Risks\n\n- The old API is dropped.';
const LEAD = 'Everything below also drops the old API.';
const limits = (text) => planText({ ...PLAN_PARTS, Limits: `${PLAN_PARTS.Limits}\n\n${text}` });

/** Proposes `given` over the English `plan` with a card kept before, and checks that nothing was sent, posted or kept. */
async function refusedOver(plan, given) {
  world = await cardWorld();
  assert.equal((await world.propose()).ok, true);
  world.github.issues[PARENT].body = parentBody(plan);
  world.service.state.requests.length = 0;
  const state = readFileSync(world.stateFile, 'utf8');

  const answer = await world.proposeFile(fileOf(given));

  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), []);
  assert.equal(readFileSync(world.stateFile, 'utf8'), state);
  return answer;
}

const STRAY = [
  { name: 'a fifth heading', plan: `${planText()}\n\n${RISKS}`, named: '### Risks' },
  { name: 'a fifth heading with nothing under it', plan: `${planText()}\n\n### Risks`, named: '### Risks' },
  { name: 'a paragraph before the first part', plan: `${LEAD}\n\n${planText()}`, named: 'text before the first ### heading' },
  { name: 'a lower heading before the first part', plan: `#### Note\n\n${planText()}`, named: 'text before the first ### heading' },
  { name: 'a part named twice', plan: `${planText()}\n\n### Limits\n\n- ${LEAD}`, named: '### Limits more than once' },
  { name: 'all three at once', plan: `${LEAD}\n\n${RISKS}\n\n${planText()}\n\n### Limits\n\n- None.\n\n${RISKS}`, named: 'text before the first ### heading, ### Risks, ### Limits more than once' },
];

for (const { name, plan, named } of STRAY) {
  test(`TC-plan-in-russian-07 a plan with ${name} is refused naming it, and nothing is sent`, async () => {
    assert.deepEqual(await refusedOver(plan, russianText(sourceOf(plan))), { ok: false, reason: outside(named) });
  });
}

const EXTRA = [
  { name: 'plan.Risks', plan: { Risks: '\u0420\u0438\u0441\u043a' }, tasks: {}, held: 'plan.Risks, which is not a part of plan 500' },
  { name: 'plan.Risks, plan.limits and tasks.503', plan: { Risks: '\u0420\u0438\u0441\u043a', limits: '' }, tasks: { 503: {} }, held: 'plan.Risks, plan.limits, which are not parts of plan 500, and tasks.503, which is not a task of plan 500' },
];

for (const { name, plan, tasks, held } of EXTRA) {
  test(`TC-plan-in-russian-07 a file that holds ${name} over a right plan is refused naming it, and nothing is sent`, async () => {
    const source = sourceOf(planText());
    const given = russianText(source, { plan });
    Object.assign(given.tasks, tasks);

    assert.deepEqual(await refusedOver(planText(), given), { ok: false, reason: `The Russian text holds ${held}, so nothing was sent.`, source });
  });
}

const INSIDE = [
  { name: '#### Details', plan: limits('#### Details\n\n- One a day.') },
  { name: '### Risks in a fenced block', plan: limits(`\`\`\`\n${RISKS}\n\`\`\``) },
];

for (const { name, plan } of INSIDE) {
  test(`TC-plan-in-russian-07 a plan with ${name} inside Limits is sent`, async () => {
    world = await cardWorld();
    world.github.issues[PARENT].body = parentBody(plan);

    assert.deepEqual(await world.proposeFile(fileOf(russianText(sourceOf(plan)))), { ok: true, plan: 500, version: 1, card: 1 });
  });
}

test('a plan with text outside its four parts is still agreed in the chat, and its tasks are in the plan', async () => {
  world = await cardWorld();
  const plan = `${LEAD}\n\n${planText()}\n\n${RISKS}`;
  world.github.issues[PARENT].body = parentBody(plan);

  assert.equal((await world.plan(String(PARENT), '--agreed-in-chat')).ok, true);
  assert.ok(world.posted()[0].includes(`Plan: ${sha256(plan)}`));
  assert.equal((await world.plan('--task', '501')).inPlan, true);
});
