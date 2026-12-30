process.env.TZ = 'Asia/Tashkent';
import { PRESSED_AT, cardWorld } from './support.mjs';
import { agreeInChat } from '../chat/support.mjs';
import { D1, D2, PARENT, PLAN_PARTS, parentBody, planText, sha256 } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { takeAgreement, takeDecline } from '../../../../owner/plan/card.mjs';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const recordOf = (plan) => [
  'Plan agreed: version 1',
  'By: the owner in the bot, version 1 of the service',
  'At: 2026-12-21 14:30 (09:30 UTC)',
  `Plan: ${plan}`,
  `Task: 501 core/x-one ${sha256(D1)}`,
  `Task: 502 docs/x-docs ${sha256(D2)}`,
].join('\n');

async function proposed() {
  world = await cardWorld();
  assert.equal((await world.propose()).version, 1);
}

test('TC-plan-agreement-card-02 next takes plan_agreed into one record by the owner in the bot with the hash kept at the propose, acknowledges it, and the task is in the plan', async () => {
  await proposed();
  const event = world.agree();

  const first = await world.next();
  const second = await world.next();

  assert.deepEqual(first.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1 }]);
  assert.equal(second.plansAgreed, undefined);
  assert.deepEqual(world.posted(), [recordOf(sha256(planText()))]);
  assert.equal(event.acked, true);
  assert.ok(world.service.state.urls.includes('GET /api/plans/500?version=1'));
  assert.equal(world.kept(), undefined);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'bot' });
});

test('TC-plan-agreement-card-02 a plan_agreed carried out again after its acknowledgement failed posts no second record', async () => {
  await proposed();
  world.agree();
  world.service.state.failingAcks = 1;

  const first = await world.next();
  const second = await world.next();

  assert.deepEqual(first.failed.map(({ kind, carriedOut }) => ({ kind, carriedOut })), [{ kind: 'plan_agreed', carriedOut: true }]);
  assert.deepEqual(second.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1, again: true }]);
  assert.equal(world.posted().length, 1);
});

test('TC-plan-agreement-card-02 a plan_agreed carried out again with the state file gone finds its record on the parent and posts no second one', async () => {
  await proposed();
  world.agree();
  world.service.state.failingAcks = 1;
  await world.next();
  rmSync(join(world.context.stateDir, 'service.json'));

  const second = await world.next();

  assert.deepEqual(second.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1 }]);
  assert.equal(world.posted().length, 1);
});

test('TC-plan-agreement-card-03 a Plan edited between the propose and the press leaves the hash shown on the card in the record, and the task answers planChanged', async () => {
  await proposed();
  const shown = sha256(planText());
  world.github.issues[PARENT].body = parentBody(planText({ ...PLAN_PARTS, Limits: PLAN_PARTS.Limits.replace('60', 'sixty') }));
  world.agree();

  await world.next();

  assert.deepEqual(world.posted(), [recordOf(shown)]);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'planChanged', plan: 500, version: 1 });
});

test('TC-plan-agreement-card-04 next lists plan_declined, posts no comment, acknowledges it, and the task has no plan', async () => {
  world = await cardWorld();
  const event = world.decline();

  const answer = await world.next();

  assert.deepEqual(answer.plansDeclined, [{ plan: 500 }]);
  assert.deepEqual(world.posted(), []);
  assert.equal(event.acked, true);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'noPlan' });
});

test('a declined card is forgotten, so a later plan_agreed of its version records nothing', async () => {
  await proposed();
  world.decline();
  await world.next();
  assert.equal(world.kept(), undefined);
  world.agree();

  const answer = await world.next();

  assert.deepEqual(answer.plansAgreed, [{ plan: 500, serviceVersion: 1, recorded: false, reason: 'No card of version 1 of plan 500 was proposed from here: propose it again with plan 500 --propose.' }]);
  assert.deepEqual(world.posted(), []);
});

const declinedCards = () => JSON.parse(readFileSync(world.stateFile, 'utf8')).planDeclines;

/** The plan of 500 proposed and declined; answers the card as it was kept while it waited. */
async function declinedCard() {
  await proposed();
  const { 500: card } = world.kept();
  world.decline();
  await world.next();
  return card;
}

test('a declined card is kept with what it showed until the plan is agreed in the chat', async () => {
  const card = await declinedCard();
  assert.deepEqual(declinedCards(), { 500: card });

  assert.equal((await agreeInChat(world.plan)).version, 1);

  assert.equal(declinedCards(), undefined);
});

test('a second Not yet with no card waiting leaves the declined one as it is', async () => {
  const card = await declinedCard();
  world.decline();

  await world.next();

  assert.deepEqual(declinedCards(), { 500: card });
});

test('a declined card stays when the service refuses the next one and goes when it takes it', async () => {
  const card = await declinedCard();
  world.service.state.planAnswers.push([422, { detail: 'refused by the test' }]);
  assert.equal((await world.propose()).ok, false);
  assert.deepEqual([declinedCards(), world.kept()], [{ 500: card }, undefined]);

  assert.equal((await world.propose()).ok, true);

  assert.equal(declinedCards(), undefined);
  assert.deepEqual(Object.keys(world.kept()), ['500']);
});

test('a plan_agreed whose tasks differ from the card kept here records nothing', async () => {
  await proposed();
  world.service.state.plans.at(-1).tasks[0].doneWhen = '- [ ] AC1: another first part.';
  world.agree();

  const answer = await world.next();

  assert.deepEqual(answer.plansAgreed, [{ plan: 500, serviceVersion: 1, recorded: false, reason: 'The tasks the service agreed are not the ones the card of plan 500 showed: propose it again with plan 500 --propose.' }]);
  assert.deepEqual(world.posted(), []);
});

test('an event that names a plan or a version past nine digits is refused as naming none, like the record and plan parse them', async () => {
  world = await cardWorld();

  await assert.rejects(takeAgreement(world.context, { at: PRESSED_AT, data: { plan: 1_000_000_000, version: 1 } }), /names no plan and version/);
  await assert.rejects(takeAgreement(world.context, { at: PRESSED_AT, data: { plan: PARENT, version: 1_000_000_000 } }), /names no plan and version/);
  assert.throws(() => takeDecline(world.context, { at: PRESSED_AT, data: { plan: 1_000_000_000 } }), /names no plan/);
  assert.deepEqual(world.posted(), []);
});
