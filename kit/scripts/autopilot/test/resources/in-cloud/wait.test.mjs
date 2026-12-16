import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { namesIn } from '../../checks/remote/account/support.mjs';
import { ENTRY, SHORT, failed, fakeAws, removeAccounts, restoreRunner, writeAccounts } from '../../checks/remote/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { CLOUD, cloudPlace } from '../cloud/support.mjs';
import { readState, untilTrue } from '../support.mjs';
import { runCloud, world } from './support.mjs';

afterEach(() => {
  restoreRunner();
  removeAccounts();
});

const NOT_PASSED = `An error occurred (AccessDeniedException) when calling the RegisterTaskDefinition operation: User: arn:aws:sts::123456789012:assumed-role/autopilot-runner/session is not authorized to perform: iam:PassRole on resource: ${ENTRY.executionRole}`;

/** Starts `run cloud` in the world of the short form while another session holds all 4 vCPU of the cloud, and answers the run once it waits. */
async function waitingRun(script = {}) {
  writeAccounts({ main: { ...ENTRY, vcpuAtOnce: 4 } });
  const { api } = world({ remote: SHORT });
  const queue = openQueue();
  const other = queue.enqueue(cloudPlace('another-session', { resource: CLOUD, vcpu: 4, capacity: 4, runnerPid: process.pid }));
  const clock = fakeClock();
  const fake = fakeAws({ clock, script });
  const running = runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });
  const dir = process.env.AUTOPILOT_RESOURCES_DIR;
  await untilTrue(() => readState(dir).some((place) => place.holder === 'session-a' && place.state === 'waiting'), 'joining the queue of the cloud');
  return { queue, other, fake, running, dir };
}

function assertHidden({ stdout, stderr, last }) {
  const log = readFileSync(last.match(/, log (.+)\)$/)[1], 'utf8');
  for (const [name, text] of [['stdout', stdout], ['stderr', stderr.join('\n')], ['log', log]]) assert.deepEqual(namesIn(text), [], `${name}: ${text}`);
}

test('TC-run-in-the-cloud-04 a run waits with no aws call while another session holds the vCPU of the cloud and starts once that place ends', async () => {
  const { queue, other, fake, running, dir } = await waitingRun();

  assert.deepEqual(fake.calls, []);
  queue.release(other.key, 'done');
  const ended = await running;

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(readState(dir), []);
  assertHidden(ended);
});

test('TC-run-in-the-cloud-04 a refusal of AWS that names the role shows no value of the entry', async () => {
  const { queue, other, fake, running } = await waitingRun({ 'ecs register-task-definition': [failed(254, NOT_PASSED)] });

  assert.deepEqual(fake.calls, []);
  queue.release(other.key, 'done');
  const ended = await running;

  assert.equal(ended.code, 125);
  assert.ok(ended.last.startsWith('resources run: no verdict of the cloud: An error occurred (AccessDeniedException)'), ended.last);
  assert.ok(ended.last.includes('<executionRole>'), ended.last);
  assertHidden(ended);
});
