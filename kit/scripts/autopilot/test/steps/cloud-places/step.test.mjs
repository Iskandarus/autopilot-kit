import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { REMOTE, fakeAws, remoteConfig, restoreRunner, runStep, started, twoCommits } from '../../checks/remote/support.mjs';
import { CLOUD, cloudPlace } from '../../resources/cloud/support.mjs';
import { readHistory, readState, untilTrue } from '../../resources/support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

test('the step called by its name takes a place for the limit of its check and gives it back', async () => {
  previous = useConfig(validConfig(remoteConfig()));
  const { root, a } = twoCommits();
  let held = [];
  fakeAws({ script: { 'ecs run-task': () => {
    held = readState(dir);
    return started();
  } } });

  const { code } = await runStep(['pytest -q', a], { root });

  assert.equal(code, 0);
  assert.deepEqual(held.map(({ resource, state, vcpu, agent, what, minutes }) => ({ resource, state, vcpu, agent, what, minutes })), [{ resource: CLOUD, state: 'holding', vcpu: 4, agent: 'remote', what: `remote ${a.slice(0, 7)}: pytest -q`, minutes: 30 }]);
  assert.deepEqual(readState(dir), []);
  assert.equal(readHistory(dir).at(-1).outcome, 'done');
});

for (const end of ['leave', 'release']) {
  test(`the step whose waiting place was given up by ${end} answers refused naming the place and starts nothing`, async () => {
    previous = useConfig(validConfig(remoteConfig({ ...REMOTE, vcpuAtOnce: 4 })));
    const { root, a } = twoCommits();
    const queue = openQueue();
    const other = queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4, runnerPid: process.pid }));
    const fake = fakeAws();

    const running = runStep(['pytest -q', a], { root });
    await untilTrue(() => readState(dir).length === 2, 'joining the queue of the cloud');
    const { key } = readState(dir).find((place) => place.state === 'waiting');
    queue[end](key);
    const { code, json } = await running;
    queue.release(other.key, 'done');

    assert.deepEqual([code, json.result, json.reason, json.stopped, json.waiting], [1, 'refused', `the place ${key} is no longer in the queue`, undefined, true]);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(readState(dir), []);
  });
}

test('a signal while the step waits for its place answers a refused line that says so', async () => {
  previous = useConfig(validConfig(remoteConfig({ ...REMOTE, vcpuAtOnce: 4 })));
  const { root, a } = twoCommits();
  const queue = openQueue();
  const other = queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4, runnerPid: process.pid }));
  const signals = new EventEmitter();
  const fake = fakeAws();

  const running = runStep(['pytest -q', a], { root, signals });
  await untilTrue(() => readState(dir).length === 2, 'joining the queue of the cloud');
  signals.emit('SIGINT');
  const { json } = await running;
  queue.release(other.key, 'done');

  assert.deepEqual([json.result, json.reason, json.stopped, json.waiting], ['refused', 'Stopped by SIGINT before the check ended.', true, true]);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(readState(dir), []);
});
