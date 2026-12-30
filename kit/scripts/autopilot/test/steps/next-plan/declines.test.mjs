import { bodyFor, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { takeDecline } from '../../../owner/plan/card.mjs';
import { updateState } from '../../../service/state.mjs';

const WAITS = { code: 'noPlan', state: 'proposed', plan: 620 };
const DECLINED = { code: 'noPlan', state: 'declined', plan: 620 };
const OLDER = { plan: 620, recorded: false, reason: 'Not yet was pressed on a card of plan 620 older than the one that waits for the owner, so the newer card still waits.' };
const REFUSED = [502, { detail: 'Telegram did not take the plan: refused by the test' }];

/** The world of 621 under 620 whose card was sent, with the Done when of 621 edited since. */
async function editedAfterCard() {
  const world = await planWorld({ tasks: [[621, { parent: 620 }]] });
  assert.equal((await world.propose(620)).ok, true);
  world.github.issues[621].body = bodyFor(621, { doneWhen: '- [ ] AC1: another end.' });
  return world;
}

async function agreesTheNewerCard(world) {
  world.agree(620);
  const agreed = await world.next();
  assert.deepEqual(agreed.plansAgreed, [{ plan: 620, version: 1, serviceVersion: 1 }]);
  assert.equal('unplanned' in rowOf(agreed, 621), false);
}

async function readsOnlyTheOlderDecline(world, press) {
  const answer = await world.next();
  assert.deepEqual(answer.plansDeclined, [OLDER]);
  assert.deepEqual(rowOf(answer, 621).unplanned, WAITS);
  assert.equal(press.acked, true);
}

test('a Not yet on an older card taken after a newer one was sent leaves the newer one waiting, and its Agree is recorded', async () => {
  const world = await editedAfterCard();
  const press = world.decline(620);
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet on the older card while the newer one is being sent leaves the newer one waiting', async () => {
  const world = await editedAfterCard();
  const { postPlan } = world.client;
  let press;
  world.client.postPlan = (body) => {
    press = world.decline(620);
    return postPlan(body);
  };
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet on a card the owner still had after the next one was refused leaves the one after it waiting', async () => {
  const world = await editedAfterCard();
  world.service.state.planAnswers.push(REFUSED);
  assert.equal((await world.propose(620)).ok, false);
  const press = world.decline(620);
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet on the newer card counts beside one on the older card in the same next', async () => {
  const world = await editedAfterCard();
  world.decline(620);
  await world.propose(620);
  world.decline(620);

  const answer = await world.next();

  assert.deepEqual(answer.plansDeclined, [OLDER, { plan: 620 }]);
  assert.deepEqual(rowOf(answer, 621).unplanned, DECLINED);
});

test('a newer card sent while the presses on the older one cannot be read is bound to no press, and the next one sent counts them', async () => {
  const world = await editedAfterCard();
  const press = world.decline(620);
  world.service.state.unanswered.add('GET /api/events');

  const unbound = await world.propose(620);
  world.service.state.unanswered.clear();

  assert.deepEqual(unbound, { ok: false, reason: 'The card of plan 620 was sent, but the presses on the cards before it could not be read, so a press on the card will not be recorded: propose it again with plan 620 --propose.' });
  assert.equal((await world.propose(620)).ok, true);
  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet on a first card whose version was not told leaves the card after it waiting', async () => {
  const world = await planWorld({ tasks: [[621, { parent: 620 }]] });
  world.service.state.unanswered.add('GET /api/plans/620');
  assert.equal((await world.propose(620)).ok, false);
  world.service.state.unanswered.clear();
  const press = world.decline(620);
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet on a first card whose sending got no answer leaves the card after it waiting', async () => {
  const world = await planWorld({ tasks: [[621, { parent: 620 }]] });
  const { postPlan } = world.client;
  world.client.postPlan = async (body) => {
    await postPlan(body);
    throw new Error('The autopilot service did not answer: the connection was lost in the test');
  };
  assert.equal((await world.propose(620)).ok, false);
  world.client.postPlan = postPlan;
  assert.equal(world.service.state.plans.length, 1);
  const press = world.decline(620);
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a Not yet kept as a decline by a next cut before it was carried out leaves the card after it waiting', async () => {
  const world = await editedAfterCard();
  const press = world.decline(620);
  assert.deepEqual(takeDecline(world, press), { plan: 620 });
  assert.equal((await world.propose(620)).ok, true);

  await readsOnlyTheOlderDecline(world, press);
  await agreesTheNewerCard(world);
});

test('a decline taken while no card is bound is told as one', async () => {
  const world = await editedAfterCard();
  world.decline(620);
  world.service.state.unanswered.add('GET /api/events');
  assert.equal((await world.propose(620)).ok, false);
  world.service.state.unanswered.clear();

  const answer = await world.next();

  assert.deepEqual(answer.plansDeclined, [{ plan: 620 }]);
  assert.deepEqual(rowOf(answer, 621).unplanned, { code: 'noPlan', state: 'open' });
});

test('a card kept with no older decline named takes any Not yet as its own', async () => {
  const world = await editedAfterCard();
  world.decline(620);
  await world.propose(620);
  updateState(world.stateDir, ({ planProposals }) => { delete planProposals[620].olderDecline; });

  const answer = await world.next();

  assert.deepEqual(answer.plansDeclined, [{ plan: 620 }]);
  assert.deepEqual(rowOf(answer, 621).unplanned, DECLINED);
});

test('an agreement leaves nothing of the cards sent for the plan in the run state', async () => {
  const world = await editedAfterCard();
  world.service.state.planAnswers.push(REFUSED);
  await world.propose(620);
  await world.propose(620);
  await agreesTheNewerCard(world);

  const state = JSON.parse(readFileSync(join(world.stateDir, 'service.json'), 'utf8'));
  assert.deepEqual(Object.keys(state).filter((key) => key.startsWith('plan')), []);
});
