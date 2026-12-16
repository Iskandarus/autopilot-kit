import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOLDER, ISSUE, MINUTE } from '../ready/support.mjs';
import { HEAVY, MINUTES, RUFF, butForm, drive, ownLogs, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-cloud-checks-side-by-side-01 checks N with cloudAtOnce 3 runs its three heavy checks at once, records them in configuration order and ready reuses them', async () => {
  world = await sideWorld({ atOnce: 3 });

  const result = await drive(world, world.checks());

  const firstStop = Math.min(...world.tasks.map(({ name, at }) => at + MINUTES[name] * MINUTE));
  assert.deepEqual(world.fake.of('ecs run-task').map(({ at }) => at < firstStop), [true, true, true]);
  assert.equal(world.queued.clock.now(), 15 * MINUTE);
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote.ran, HEAVY);
  const record = world.record();
  assert.deepEqual(butForm(record.checks).map(({ name, exitCode, remote }) => [name, exitCode, remote]), [[RUFF, 0, undefined], ...HEAVY.map((name) => [name, 0, true])]);
  assert.deepEqual(record.checks.map(({ log }) => log === record.log), [true, true, true, true, true]);
  const text = world.recordLog();
  const blocks = ownLogs(record.log);
  assert.deepEqual(blocks.map((block) => block.split('\n')[0]), HEAVY.map((name) => `$ ${name}`));
  assert.deepEqual(blocks.map((block) => block.endsWith(`passed\n\n`)), [true, true, true]);
  const before = text.slice(0, text.length - blocks.join('').length);
  assert.equal(text, before + blocks.join(''));
  assert.ok(before.startsWith(`# checks of issue ${ISSUE} in `), before);
  assert.ok(before.endsWith(`=> ${RUFF} passed\n\n`), before);

  const again = await drive(world, world.ready());

  assert.equal(again.ok, true, again.reason);
  assert.deepEqual(butForm(again.reused).map(({ name }) => name), [RUFF, ...HEAVY]);
  assert.equal(world.fake.of('ecs run-task').length, 3);
});
