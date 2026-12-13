import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { TASK, answered, failed, json, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES, modeWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const UNREACHABLE = 'Could not connect to the endpoint URL: "https://ecs.us-east-1.amazonaws.com/"';
const STARTED_BY = 'autopilot-example-sandbox';
const LOST = `A task may have started under --started-by ${STARTED_BY}: aws ecs run-task answered with no JSON`;
const NOT_CLEAN = "the worktree is not clean, or its tree is not the pull request head's";
const QUOTA = json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] });

const reasonOf = (check, why, more = '') => `The cloud gave no verdict on ${check}: ${why}. checks.runOn is "cloud", so nothing ran on this machine.${more}`;

const EXAMPLES = [
  { name: 'a quota failure', script: { 'ecs run-task': [QUOTA] }, why: VCPU_LIMIT, noVerdict: { reason: VCPU_LIMIT } },
  {
    name: 'a run-task answer lost twice',
    script: { 'ecs run-task': [answered(''), answered('')] },
    why: LOST,
    noVerdict: { reason: `${LOST}.`, taskMayHaveStarted: true, startedBy: STARTED_BY },
    more: ` A task may still run in the cloud: --started-by ${STARTED_BY}.`,
  },
  {
    name: 'a task that could not be stopped',
    script: { 'ecs describe-tasks': [taskState('RUNNING'), failed(255, UNREACHABLE)], 'ecs stop-task': [failed(254, UNREACHABLE)] },
    why: UNREACHABLE,
    noVerdict: { reason: UNREACHABLE, taskLeft: TASK },
    more: ` A task may still run in the cloud: ${TASK}.`,
  },
];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Asserts that no heavy check ran here, no place was taken and the gate left no record, baseline, gate, card or notice. */
function assertNothingElse() {
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.lines(), []);
  assert.equal(existsSync(world.recordFile()), false);
  const { baselineGreen, baselineRed, gates } = world.state();
  assert.deepEqual([baselineGreen, baselineRed, gates], [undefined, undefined, undefined]);
  assert.deepEqual([world.service.state.cards, world.service.state.notices], [[], []]);
}

for (const { gate, call } of GATES) {
  for (const { name, script, why, noVerdict, more } of EXAMPLES) {
    test(`TC-run-on-modes-03 ${gate} in cloud ends at the first check with no verdict, on ${name}`, async () => {
      world = await modeWorld({ runOn: 'cloud' }, { script });

      const result = await call(world);

      assert.equal(result.ok, false);
      assert.equal(result.reason, reasonOf(PYTEST, why, more));
      assert.deepEqual(result.remote, { ran: [], fellBack: [], noVerdict: { check: PYTEST, ...noVerdict } });
      assert.equal(world.fake.of('s3 cp').length, 1);
      assertNothingElse();
    });
  }

  test(`${gate} in cloud sends every heavy check to the cloud and takes no place`, async () => {
    world = await modeWorld({ runOn: 'cloud' });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { ran: [PYTEST, NODE_TEST], fellBack: [] });
    assert.equal(world.fake.of('ecs run-task').length, 2);
    assert.deepEqual(world.localRuns(), []);
    assert.deepEqual(world.lines(), []);
  });

  test(`${gate} in cloud keeps a check that failed there a failure, not a missing verdict`, async () => {
    world = await modeWorld({ runOn: 'cloud' }, { script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } });

    const result = await call(world);

    assert.equal(result.ok, false);
    assert.equal('noVerdict' in result.remote, false);
    assert.deepEqual(world.service.state.cards, []);
    assert.deepEqual(world.localRuns(), []);
  });
}

test('TC-run-on-modes-03 ready in cloud on a worktree that is not clean answers so and runs nothing', async () => {
  world = await modeWorld({ runOn: 'cloud' });
  world.github.dirty = true;

  const result = await world.ready();

  assert.deepEqual(result, { ok: false, reason: reasonOf(PYTEST, NOT_CLEAN), remote: { ran: [], fellBack: [], noVerdict: { check: PYTEST, reason: NOT_CLEAN } } });
  assert.deepEqual(world.fake.calls, []);
  assertNothingElse();
});

test('ready in cloud posts no card when a check after a green one gets no verdict', async () => {
  world = await modeWorld({ runOn: 'cloud' }, { script: { 'ecs run-task': [started(), QUOTA] } });

  const result = await world.ready();

  assert.equal(result.reason, reasonOf(NODE_TEST, VCPU_LIMIT));
  assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [], noVerdict: { check: NODE_TEST, reason: VCPU_LIMIT } });
  assertNothingElse();
});

test('checks N in cloud names the checks that had failed before the one with no verdict', async () => {
  world = await modeWorld({ runOn: 'cloud' }, { script: { 'ecs run-task': [started(), QUOTA], 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } });

  const result = await world.checks();

  assert.ok(result.reason.startsWith(`${reasonOf(NODE_TEST, VCPU_LIMIT)} Failed before it: ${PYTEST}. The output is in `), result.reason);
  assertNothingElse();
});
