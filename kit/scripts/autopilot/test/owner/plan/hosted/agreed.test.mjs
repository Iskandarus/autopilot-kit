process.env.TZ = 'Asia/Tashkent';
import { cardWorld, carriedText, fileOf, judgedFile, planShown, russianText } from '../card/support.mjs';
import { agreedShown, russianFor } from '../chat/support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { PARENT, recordOfVersion1 } from '../support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { hostOfRun } from '../../../../run/launch.mjs';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

async function worldUnder(host) {
  world = await cardWorld();
  world.context.host = hostOfRun({ AUTOPILOT_HOST: host });
}

test('TC-hosted-chat-agreement-03 a hosted session sends the whole plan and the card to the bot, and the press there becomes the record', async () => {
  await worldUnder('4242');
  const given = russianText(SOURCE);

  const proposed = await world.proposeFile(fileOf(given));

  assert.deepEqual(proposed, { ok: true, plan: 500, version: 1, card: 1 });
  assert.equal(planShown(world.notices()), carriedText(given));
  assert.deepEqual(world.service.state.plans.map(({ plan, tasks }) => ({ plan, tasks: tasks.map(({ issue }) => issue) })), [{ plan: 500, tasks: [501, 502] }]);
  assert.deepEqual(world.posted(), []);

  world.agree();
  const answer = await world.next();

  assert.deepEqual(answer.plansAgreed, [{ plan: 500, version: 1, serviceVersion: 1 }]);
  assert.deepEqual(world.posted(), [recordOfVersion1().replace('By: the owner in the chat', 'By: the owner in the bot, version 1 of the service')]);
  assert.deepEqual(await world.plan('--task', '501'), { ok: true, inPlan: true, plan: 500, version: 1, by: 'bot' });
});

test('TC-hosted-chat-agreement-04 with AUTOPILOT_HOST empty the plan is agreed in the chat as in the editor, and the bot gets the whole plan', async () => {
  await worldUnder('');
  const given = russianFor(SOURCE);

  const answer = await world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(given), '--judged', judgedFile(given));

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: true });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.equal(agreedShown(world.notices()), carriedText(given));
});
