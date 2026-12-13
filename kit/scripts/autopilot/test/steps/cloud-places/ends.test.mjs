import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { json, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { AWS, CLOUD } from '../../resources/cloud/support.mjs';
import { HOLDER, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { cloudWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = json({ tasks: [], failures: [{ reason: "You've reached the limit on the number of vCPUs you can run concurrently" }] });
const untilStopped = (call, aws) => (aws.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: null, stopCode: 'UserInitiated', stoppedReason: 'stopped' }) : taskState('RUNNING'));

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const ENDS = [
  { name: 'exits 0', outcome: 'done', ok: true },
  { name: 'exits 1', outcome: 'failed', ok: false, script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] } },
  { name: 'is past its limit', outcome: 'failed', ok: false, script: { 'ecs describe-tasks': untilStopped } },
  { name: 'is refused by the quota', outcome: 'failed', ok: true, script: { 'ecs run-task': QUOTA }, fallsBack: true },
  { name: 'is ended by a SIGINT', outcome: 'stopped', ok: false, script: { 'ecs describe-tasks': () => {
    setImmediate(() => world.fake.signals.emit('SIGINT'));
    return taskState('RUNNING');
  } } },
];

for (const { gate, call, place } of GATES) {
  for (const { name, outcome, ok, script, fallsBack = false } of ENDS) {
    test(`TC-cloud-places-04 ${gate} holds one place in the cloud at run-task and gives it back ${outcome} when the run ${name}`, async () => {
      world = await cloudWorld({ runOn: 'hybrid', cheap: [NODE_TEST] }, { script });

      const result = await call(world);

      assert.equal(result.ok, ok, result.reason);
      assert.equal(world.atRun.length, 1);
      const [{ at, places }] = world.atRun;
      assert.equal(places.length, 1);
      const [held] = places;
      assert.deepEqual([held.resource, held.machine, held.state, held.vcpu, held.what, held.holder], [CLOUD, AWS, 'holding', 4, place(PYTEST), HOLDER]);
      assert.deepEqual([held.cloudTask, held.runnerPid, held.minutes, 'pid' in held, 'capacity' in held], ['starting', process.pid, 30, false, false]);
      assert.equal(Date.parse(held.until), at + 40 * MINUTE);
      assert.deepEqual(world.cloudPlaces(), []);
      assert.deepEqual(world.cloudLines().map((line) => [line.event, line.outcome]), [['joined', undefined], ['admitted', undefined], ['ended', outcome]]);
      const lines = world.allLines();
      const local = lines.findIndex((line) => line.event === 'joined' && line.resource === 'cpu');
      assert.equal(local >= 0, fallsBack);
      if (fallsBack) assert.ok(lines.findIndex((line) => line.event === 'ended' && line.resource === CLOUD) < local, 'the cloud place ends before the local one joins');
    });
  }
}
