process.env.TZ = 'Asia/Tashkent';
import { fileOf } from '../card/support.mjs';
import { PARENT, PLAN_PARTS, parentBody, planText, planWorld, recordOfVersion1, sha256 } from '../support.mjs';
import { LETTER, SOURCE } from '../notices/support.mjs';
import { russianFor } from './support.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const ALL_MISSING = 'Plan 500 goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: title, plan.hash, plan.Implementation, plan.Limits, plan.Decisions, plan.Trade-offs, tasks.501.hash, tasks.501.title, tasks.501.doneWhen, tasks.502.hash, tasks.502.title, tasks.502.doneWhen.';
const SIXTY = planText({ ...PLAN_PARTS, Limits: PLAN_PARTS.Limits.replace('60', 'sixty') });

const withFile = (given) => ['--ru-file', fileOf(given)];

function withoutLimits() {
  const given = russianFor(SOURCE);
  delete given.plan.Limits;
  return given;
}

const EXAMPLES = [
  { name: 'no --ru-file', args: () => [], reason: () => ALL_MISSING },
  { name: 'a file with no plan.Limits', args: () => withFile(withoutLimits()), reason: () => 'The Russian text of plan 500 is not complete, so nothing was sent. Missing: plan.Limits.' },
  { name: 'a file with an extra tasks.503', args: () => withFile(russianFor({ ...SOURCE, tasks: { ...SOURCE.tasks, 503: SOURCE.tasks[502] } })), reason: () => 'The Russian text holds tasks.503, which is not a task of plan 500, so nothing was sent.' },
  { name: 'a file that does not exist', args: () => ['--ru-file', join(world.context.root, 'none.json')], reason: () => `The file ${join(world.context.root, 'none.json')} of --ru-file is not readable: ENOENT.` },
  { name: 'a file made before 60 in the English Limits became sixty', args: () => withFile(russianFor(SOURCE)), plan: SIXTY, reason: () => 'The Russian text was made for another version of plan, so nothing was sent: translate the changed text again and take its hash from source.' },
  { name: 'a title of 257 characters', args: () => withFile(russianFor(SOURCE, { title: LETTER.repeat(257) })), reason: () => 'The Russian title of plan 500 has 257 characters, and a notice takes 256, so nothing was sent.' },
];

for (const { name, args, plan = planText(), reason } of EXAMPLES) {
  test(`TC-chat-plan-in-russian-02 ${name} is refused in the chat as --propose refuses it, with nothing sent and nothing recorded`, async () => {
    world = await planWorld();
    world.github.issues[PARENT].body = parentBody(plan);
    const given = args();

    const answer = await world.plan(String(PARENT), '--agreed-in-chat', ...given);

    assert.deepEqual(answer, { ok: false, reason: reason(), source: { ...SOURCE, plan: sha256(plan) } });
    assert.deepEqual(await world.plan(String(PARENT), '--propose', ...given), answer);
    assert.deepEqual(world.service.state.requests, []);
    assert.deepEqual(world.posted(), []);
  });
}

test('TC-chat-plan-in-russian-02 a call with no file over a plan already agreed is refused the same way, and version 1 stays the only comment', async () => {
  world = await planWorld();
  world.say(recordOfVersion1());

  const answer = await world.plan(String(PARENT), '--agreed-in-chat');

  assert.deepEqual(answer, { ok: false, reason: ALL_MISSING, source: SOURCE });
  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
});

const RISKS = `${planText()}\n\n### Risks\n\n- The old API is dropped.`;

test('TC-chat-plan-in-russian-03 a plan that also holds ### Risks is refused naming it, with nothing sent and nothing recorded', async () => {
  world = await planWorld();
  world.github.issues[PARENT].body = parentBody(RISKS);

  const answer = await world.plan(String(PARENT), '--agreed-in-chat', ...withFile(russianFor({ ...SOURCE, plan: sha256(RISKS) })));

  assert.deepEqual(answer, { ok: false, reason: 'The plan of issue 500 has text outside its four parts, so nothing was sent: ### Risks. Move it into a part, as the bot shows the owner only one text for each of Implementation, Limits, Decisions, Trade-offs.' });
  assert.deepEqual(world.service.state.requests, []);
  assert.deepEqual(world.posted(), []);
});

test('TC-chat-plan-in-russian-03 a record posted earlier over a plan with ### Risks still holds its tasks in the plan', async () => {
  world = await planWorld();
  world.github.issues[PARENT].body = parentBody(RISKS);
  world.say(recordOfVersion1().replace(SOURCE.plan, sha256(RISKS)));

  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat' });
});
