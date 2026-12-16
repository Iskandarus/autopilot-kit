import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { afterEach, test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { ConfigError } from '../../../config/load.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { drive, gatePlaces, sideConfig, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const REFUSAL = 'autopilot.config.json: checks.cloudAtOnce must be a whole number of 1 or more.';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const stoppedOf = (arn) => world.fake.of('ecs describe-tasks').find((call) => call.args.includes(arn) && call.answer.stdout.includes('"STOPPED"'));

/** The gate log of `checks N` with `atOnce`, after the assertions every example shares, its sandbox folder named alike. */
async function oneAfterAnother(atOnce) {
  world = await sideWorld({ atOnce });

  const result = await drive(world, world.checks());

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(world.seen.map(({ places }) => gatePlaces(places).length <= 1), world.seen.map(() => true));
  const [pytest, nodeTest] = world.tasks;
  assert.deepEqual([pytest.name, nodeTest.name], [PYTEST, NODE_TEST]);
  const nodeRun = world.fake.of('ecs run-task')[1];
  assert.ok(stoppedOf(pytest.arn).index < nodeRun.index);
  assert.equal(world.queued.clock.now(), 36 * MINUTE);
  const log = world.recordLog().replaceAll(dirname(world.context.root), '<sandbox>');
  await world.close();
  world = null;
  return log;
}

test('TC-cloud-checks-side-by-side-02 checks N with cloudAtOnce absent or 1 sends one check after another, with the same gate log', async () => {
  const absent = await oneAfterAnother(undefined);
  const one = await oneAfterAnother(1);

  assert.equal(one, absent);
});

test('TC-cloud-checks-side-by-side-02 checks.cloudAtOnce takes 1 and 3 and changes no checks hash', () => {
  const hashes = [undefined, 1, 3].map((atOnce) => checksConfigHash(sideConfig({ atOnce })));

  assert.deepEqual([sideConfig({ atOnce: 1 }).checks.cloudAtOnce, sideConfig({ atOnce: 3 }).checks.cloudAtOnce, sideConfig().checks.cloudAtOnce], [1, 3, 1]);
  assert.deepEqual(hashes, [hashes[0], hashes[0], hashes[0]]);
});

for (const value of [0, -1, 1.5, '2', true, null]) {
  test(`TC-cloud-checks-side-by-side-02 checks.cloudAtOnce ${JSON.stringify(value)} is refused`, () => {
    assert.throws(() => sideConfig({ atOnce: value }), (error) => error instanceof ConfigError && error.message === REFUSAL);
  });
}
