import '../../support/sandbox.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { connect } from '../../../service/api.mjs';
import { openState } from '../../../service/state.mjs';
import { steps } from '../../../skill.mjs';
import { answered, json, restoreRunner, stoppedTask } from '../../checks/remote/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { C1, C2, HOLDER, ISSUE, testQueue, timeChecks } from '../ready/support.mjs';
import { PYTEST, chainAws, gateConfig } from '../remote-gates/support.mjs';
import { checksWorld, listenedDuring, listenersLeft } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** The world of a `baseline` on the same configuration and fakes. */
async function baselineWorld({ config = {}, script } = {}) {
  const previous = useConfig(gateConfig(config));
  const service = await fakeService();
  const github = fakeGitHub();
  const queued = testQueue({ stepped: true });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }), queue: queued.queue };
  const fake = chainAws(github, context, { script });
  return {
    service,
    github,
    queued,
    fake,
    baseline: () => steps.baseline(context),
    nothingDone() {
      const { baselineGreen, baselineRed } = openState(context.stateDir).data;
      assert.deepEqual([baselineGreen, baselineRed, service.state.notices], [undefined, undefined, []]);
    },
    close() {
      restoreRunner();
      useConfig(previous);
      return service.close();
    },
  };
}

const GATES = {
  ready: { open: checksWorld, nothingDone: () => assert.deepEqual(world.service.state.cards, []) },
  baseline: { open: baselineWorld, nothingDone: () => world.nothingDone() },
  checks: {
    open: checksWorld,
    nothingDone() {
      assert.equal(existsSync(world.recordFile()), false);
      assert.deepEqual(world.events('checks'), []);
    },
  },
};

const UNWATCHED = [
  ...Object.keys(GATES).map((gate) => ({ gate, name: 'without a remote section', options: { config: { remote: false } } })),
  { gate: 'ready', name: 'with remote skipped', options: { world: { head: C2, prHead: C1 } }, skipped: true },
];

for (const { gate, name, options, skipped = false } of UNWATCHED) {
  test(`TC-checks-remote-06 ${gate} ${name} adds no listener to the signals`, async () => {
    world = await GATES[gate].open(options);
    let result;

    const seen = await listenedDuring([world.fake.signals, process], async () => { result = await world[gate](); });

    assert.equal(result.ok, true, result.reason);
    assert.equal(typeof result.remote?.skipped, skipped ? 'string' : 'undefined');
    assert.deepEqual(seen, []);
  });
}

for (const [gate, { open }] of Object.entries(GATES)) {
  test(`TC-checks-remote-06 a local run that throws inside a remote ${gate} leaves no signal listener`, async () => {
    world = await open({ script: QUOTA });
    const logs = join(world.github.commonDir, 'autopilot', 'logs');
    let during = 0;
    timeChecks(world.queued.clock, { [PYTEST]: { at: [() => {
      during = listenersLeft(world.fake.signals);
      rmSync(logs, { recursive: true });
      mkdirSync(join(logs, '..'), { recursive: true });
    }] } });

    await assert.rejects(world[gate](), { code: 'ENOENT' });

    assert.equal(during, 4);
    assert.equal(listenersLeft(world.fake.signals), 0);
  });

  for (const turns of [1, 2]) {
    test(`TC-checks-remote-06 a SIGINT ${turns} loop turn(s) after the verdict of the last check of ${gate} hands nothing over and records nothing`, async () => {
      const later = (left, { signals }) => setImmediate(() => (left > 1 ? later(left - 1, { signals }) : signals.emit('SIGINT')));
      world = await open({ script: { 's3 rm': () => {
        later(turns, world.fake);
        return answered();
      } } });

      const result = await world[gate]();

      assert.equal(result.ok, false);
      assert.match(result.reason, new RegExp(`^${gate} was stopped by a signal while the heavy checks ended, and started nothing more`));
      assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
      GATES[gate].nothingDone();
      assert.equal(listenersLeft(world.fake.signals), 0);
    });
  }
}

test('a SIGINT after a remote check that failed is a stop of checks, not a red record', async () => {
  world = await checksWorld({ config: { extra: true }, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })], 's3 rm': () => {
    world.fake.signals.emit('SIGINT');
    return answered();
  } } });

  const result = await world.checks();

  assert.equal(result.reason, `checks was stopped by a signal while pytest -q ran remotely, and started nothing more, so no record was written. The output is in ${join(world.github.commonDir, 'autopilot', 'logs', `checks-${ISSUE}-abc1234.log`)}. Run checks again.`);
  assert.equal(world.fake.of('ecs run-task').length, 1);
  GATES.checks.nothingDone();
});
