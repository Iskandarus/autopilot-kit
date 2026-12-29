process.env.TZ = 'Asia/Tashkent';
import { cardWorld, fileOf, russianText } from '../card/support.mjs';
import { SOURCE } from '../notices/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { hostOfRun } from '../../../../run/launch.mjs';

const HOSTED = 'The service does not take plans yet, and a hosted session records no agreement from its chat: ask the owner to update the service and then run plan 500 --propose again, or to agree the plan in the editor chat.';
const EDITOR = 'The service does not take plans yet: agree the plan in the chat with plan 500 --agreed-in-chat.';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

async function refusedUnder(environment, reason) {
  world = await cardWorld();
  world.context.host = hostOfRun(environment);
  world.service.state.plansRoute = false;

  const answer = await world.proposeFile(fileOf(russianText(SOURCE)));

  assert.deepEqual(answer, { ok: false, reason });
  assert.equal(world.service.state.requests.at(-1), 'POST /api/plans');
  assert.deepEqual(world.posted(), []);
  assert.equal(world.kept(), undefined);
}

test('TC-hosted-plan-old-service-01 a hosted session on a service that takes no plans is told to ask the owner for an update or an agreement in the editor chat, and nothing is recorded', async () => {
  await refusedUnder({ AUTOPILOT_HOST: '4242' }, HOSTED);

  assert.ok(!HOSTED.includes('--agreed-in-chat'));
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: false, reason: 'noPlan' });
});

for (const [name, environment] of [['not set', {}], ['empty', { AUTOPILOT_HOST: '' }]]) {
  test(`TC-hosted-plan-old-service-02 with AUTOPILOT_HOST ${name} the answer names the agreement in the chat as before, and nothing is recorded`, async () => {
    await refusedUnder(environment, EDITOR);
  });
}
