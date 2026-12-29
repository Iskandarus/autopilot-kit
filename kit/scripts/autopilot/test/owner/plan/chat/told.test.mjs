process.env.TZ = 'Asia/Tashkent';
import { carriedText, fileOf, judgedFile } from '../card/support.mjs';
import { PARENT, planWorld, recordOfVersion1 } from '../support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { agreedShown, russianFor } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

test('TC-chat-plan-in-russian-04 a second notice the bot does not take leaves the record and stops there, and the same call sends every part again with no second record', async () => {
  world = await planWorld();
  const { service } = world.context;
  let tried = 0;
  world.context.service = { ...service, notify: (notice) => (++tried === 2 ? Promise.resolve('failed') : service.notify(notice)) };
  const given = russianFor(SOURCE);
  const agree = () => world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(given), '--judged', judgedFile(given));

  const answer = await agree();

  assert.deepEqual(answer, { ok: true, plan: 500, version: 1, tasks: 2, told: false, toldReason: "Part 2 of 3 of the plan's text did not reach the bot: The service did not take the notice." });
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
  assert.equal(tried, 2);
  assert.equal(world.notices().length, 1);

  world.context.service = service;
  assert.deepEqual(await agree(), { ok: true, version: 1, again: true });
  assert.equal(world.notices().length, 4);
  assert.equal(agreedShown(world.notices().slice(1)), carriedText(given));
  assert.deepEqual(world.posted(), [recordOfVersion1()]);
});

test('a second notice not taken on a repeated call is named in its answer', async () => {
  world = await planWorld();
  world.say(recordOfVersion1());
  const { service } = world.context;
  let tried = 0;
  world.context.service = { ...service, notify: (notice) => (++tried === 2 ? Promise.resolve('failed') : service.notify(notice)) };

  const answer = await world.plan(String(PARENT), '--agreed-in-chat', '--ru-file', fileOf(russianFor(SOURCE)), '--judged', judgedFile(russianFor(SOURCE)));

  assert.deepEqual(answer, { ok: true, version: 1, again: true, told: false, toldReason: "Part 2 of 3 of the plan's text did not reach the bot: The service did not take the notice." });
});
