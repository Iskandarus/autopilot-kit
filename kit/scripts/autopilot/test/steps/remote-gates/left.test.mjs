import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { TASK, failed, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { PYTEST, readyWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const DENIED = failed(254, 'An error occurred (AccessDeniedException) when calling the StopTask operation');

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** `ready` on a task that answers `status` until its stop and `end` after it. */
async function readyOn({ status = 'RUNNING', end = {}, stopRefused = false, interrupted = false }) {
  world = await readyWorld({
    config: { limitMinutes: 20 },
    script: {
      'ecs describe-tasks': (call, aws) => {
        if (interrupted) setImmediate(() => world.fake.signals.emit('SIGINT'));
        return aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped', ...end }) : taskState(status);
      },
      ...(stopRefused ? { 'ecs stop-task': [DENIED] } : {}),
    },
  });
  return world.ready();
}

for (const [name, interrupted, ran] of [['the limit passed', false, [PYTEST]], ['a SIGINT ended', true, []]]) {
  test(`TC-remote-gates-09 a run ${name} whose stop-task failed is named in left`, async () => {
    const result = await readyOn({ interrupted, stopRefused: true });

    assert.equal(result.ok, false);
    assert.deepEqual(result.remote, { ran, fellBack: [], left: [{ check: PYTEST, taskLeft: TASK }] });
    assert.deepEqual(world.localRuns(), []);
  });

  test(`TC-remote-gates-09 a run ${name} whose task stopped leaves no left key`, async () => {
    const result = await readyOn({ interrupted });

    assert.equal(result.ok, false);
    assert.deepEqual(result.remote, { ran, fellBack: [] });
    assert.equal(world.fake.of('ecs stop-task').length, 1);
  });
}
