process.env.TZ = 'Asia/Tashkent';
import { ISSUE } from '../../merge/step/support.mjs';
import { agreedShown, russianFor } from '../chat/support.mjs';
import { LINE, PATHS, SOURCE, pathsWorld, recordWith } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Lets the bot take every notice but those `refuses` names by their place, and answers how many records stood on 500 before each. */
function watchNotices(refuses = () => false) {
  const { service } = world.context;
  const before = [];
  world.context.service = {
    ...service,
    notify(notice) {
      before.push(world.records().length);
      return refuses(before.length) ? Promise.resolve('failed') : service.notify(notice);
    },
  };
  return { before, restore: () => { world.context.service = service; } };
}

const agree = () => world.withFile('--agreed-in-chat', russianFor(SOURCE));

test('TC-agreed-owner-paths-07 a second notice the bot does not take leaves no record and no plan, and the same call sends every part before the one record of version 1', async () => {
  world = await pathsWorld({ agreed: false });
  const refusing = watchNotices((place) => place === 2);

  assert.deepEqual(await agree(), { ok: false, reason: "The plan names owner paths and the bot did not take its whole text, so the agreement is not recorded: Part 2 of 3 of the plan's text did not reach the bot: The service did not take the notice." });
  assert.deepEqual(world.records(), []);
  assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: false, reason: 'noPlan' });
  assert.equal(world.notices().length, 1);

  refusing.restore();
  const { before } = watchNotices();
  assert.deepEqual(await agree(), { ok: true, plan: 500, version: 1, tasks: 2, told: true });
  assert.deepEqual(before, [0, 0, 0]);
  assert.notEqual(agreedShown(world.notices().slice(1)), null);
  assert.deepEqual(world.records(), [recordWith(` ${LINE}`)]);
  assert.deepEqual((await world.plan('--task', ISSUE)).ownerPaths, PATHS);
});

test('a bot that takes no notice at all leaves a plan with owner paths unrecorded, and a repeat over a record already there posts nothing', async () => {
  world = await pathsWorld({ agreed: false });
  const refusing = watchNotices(() => true);

  const refused = await agree();
  assert.equal(refused.ok, false);
  assert.ok(refused.reason.endsWith('so the agreement is not recorded: The service did not take the notice.'), refused.reason);
  assert.deepEqual(world.records(), []);

  refusing.restore();
  await agree();
  assert.deepEqual(await agree(), { ok: true, version: 1, again: true });
  assert.equal(world.records().length, 1);
});
