import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { ISSUE, ITEM_WRITE, finishWorld } from './support.mjs';

let world;

afterEach(() => world.service.close());

function dropMergedEvents() {
  const kept = readFileSync(world.events, 'utf8').split('\n').filter((line) => line && !line.includes('"event":"merged"'));
  writeFileSync(world.events, `${kept.join('\n')}\n`);
}

test('TC-finish-task-07 a call cut after the card has its merged event written by the repeat, and a third call writes nothing', async () => {
  world = await finishWorld();
  assert.equal((await world.finish()).ok, true);
  dropMergedEvents();
  assert.deepEqual(world.merged(), []);

  const repeat = await world.finish();

  assert.deepEqual([repeat.ok, repeat.already], [true, true]);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);

  const third = await world.finish();

  assert.deepEqual([third.ok, third.already], [true, true]);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);
  assert.equal(world.comments().length, 1);
});

test('TC-finish-task-07 an Agent clear that was refused is done by the repeat, and a third call writes nothing', async () => {
  world = await finishWorld();
  world.github.restFailures[ITEM_WRITE] = [null, 'gh: Resource not accessible by personal access token (HTTP 403)'];

  const first = await world.finish();

  assert.deepEqual([first.ok, first.card, first.agent.ok], [true, 'Done', false]);
  assert.deepEqual(world.card(), ['Done', 'flutter']);

  const repeat = await world.finish();

  assert.deepEqual([repeat.ok, repeat.already, repeat.agent.ok], [true, true, true]);
  assert.deepEqual(world.card(), ['Done', null]);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);

  world.journal.length = 0;
  const third = await world.finish();

  assert.deepEqual([third.ok, third.already], [true, true]);
  assert.deepEqual(world.journal, []);
  assert.deepEqual(world.merged(), [[ISSUE, true]]);
});
