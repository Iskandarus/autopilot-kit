import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { CUT, HIDDEN } from '../../checks/remote/account/hidden.mjs';
import { namesIn, writeBoth } from '../../checks/remote/account/support.mjs';
import { TASK, answered, failed, taskState } from '../../checks/remote/support.mjs';
import { CLOUD, cloudPlace } from '../../resources/cloud/support.mjs';
import { untilTrue } from '../../resources/support.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { accountWorld, shortForm } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const LEFT = 'arn:aws:ecs:us-east-1:<account>:task/<cluster>/0123456789abcdef0123456789abcdef';
const STARTED_BY = 'autopilot-example-sandbox';
const LIKE_THE_PROFILE = ['node scripts/autopilot/x.mjs', 'flutter drive --profile autopilot'];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function checksWith(mode, script) {
  writeBoth();
  world = await accountWorld({ cheap: [NODE_TEST], ...mode }, { script });
  return world.checks();
}

const told = (result) => JSON.stringify(result) + world.logs();

for (const runOn of ['hybrid', 'cloud']) {
  const reasonOf = ({ remote }) => (runOn === 'cloud' ? remote.noVerdict.reason : remote.fellBack[0].reason);

  for (const { name, script, reason } of HIDDEN) {
    test(`TC-cloud-names-outside-git-04 checks N in ${runOn} hides the names in ${name}`, async () => {
      const result = await checksWith({ runOn }, script);

      assert.equal(reasonOf(result), reason);
      assert.deepEqual(namesIn(told(result)), []);
      if (runOn === 'cloud') assert.equal(result.reason, `The cloud gave no verdict on ${PYTEST}: ${reason}. checks.runOn is "cloud", so nothing ran on this machine.`);
      else assert.ok(world.logs().includes(`(the remote run of ${PYTEST} gave no verdict: ${reason}; it runs here)`));
    });
  }

  for (const { name, script } of CUT) {
    test(`TC-cloud-names-outside-git-04 checks N in ${runOn} leaves no part of an account number that the cut meets in ${name}`, async () => {
      const result = await checksWith({ runOn }, script);

      assert.ok(reasonOf(result).length <= 300);
      assert.ok(!told(result).includes('123456'));
    });
  }
}

for (const { gate, call, place } of GATES) {
  test(`TC-cloud-names-outside-git-04 ${gate} hides the account in the name of its place once that was given up`, async () => {
    writeBoth({ vcpuAtOnce: 4 });
    world = await accountWorld({ runOn: 'cloud', cheap: [NODE_TEST] });
    const { queue } = world.queued;
    queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4 }));
    const running = call(world);
    const waiting = () => world.cloudPlaces().find(({ what, state }) => what === place(PYTEST) && state === 'waiting');
    await untilTrue(waiting, 'the wait for a place');
    const { key } = waiting();

    queue.leave(key);
    const result = await running;

    const step = gate.split(' ')[0];
    assert.equal(result.reason, `The queue gave ${step} no place for ${PYTEST}: the place ${key.replace(CLOUD, 'cloud:aws/<account>/us-east-1')} is no longer in the queue. Call ${step} again.`);
    assert.deepEqual(namesIn(told(result)), []);
  });
}

test('TC-cloud-names-outside-git-05 a left task keeps its id in the answer and its whole ARN in the queue', async () => {
  const unreachable = failed(255, 'Could not connect to the endpoint URL');
  const result = await checksWith({ runOn: 'cloud' }, { 'ecs describe-tasks': [taskState('RUNNING'), unreachable], 'ecs stop-task': [unreachable] });

  assert.ok(result.reason.endsWith(` A task may still run in the cloud: ${LEFT}.`), result.reason);
  assert.equal(result.remote.noVerdict.taskLeft, LEFT);
  assert.deepEqual(world.cloudPlaces().map(({ left, cloudTask }) => [left, cloudTask]), [[TASK, TASK]]);
  assert.deepEqual(namesIn(told(result)), []);
});

test('TC-cloud-names-outside-git-05 a check past its limit names its left task in the same form', async () => {
  writeBoth();
  world = await accountWorld({ runOn: 'cloud', cheap: [NODE_TEST] }, { script: { 'ecs describe-tasks': () => taskState('RUNNING'), 'ecs stop-task': [failed(254, 'x')] } });

  const { remote } = await world.checks();

  assert.deepEqual(remote.left, [{ check: PYTEST, taskLeft: LEFT }]);
});

for (const check of LIKE_THE_PROFILE) {
  const withCheck = (raw) => {
    shortForm(raw);
    raw.checks.areas[0].checks = [{ run: check.split(' ') }];
  };

  test(`TC-cloud-names-outside-git-05 the passed check ${check} keeps its line in the log and is reused by ready`, async () => {
    writeBoth();
    world = await accountWorld({ runOn: 'cloud', change: withCheck });
    const checked = await world.checks();
    assert.equal(checked.ok, true, checked.reason);
    assert.ok(world.recordLog().endsWith(`=> ${check} passed\n\n`));
    const calls = world.fake.calls.length;

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.ok(result.reused.some(({ name }) => name === check));
    assert.equal(world.fake.calls.length, calls);
  });

  test(`TC-cloud-names-outside-git-04 the last line of the check ${check} holds its name as configured and the names of the reason hidden`, async () => {
    writeBoth();
    const [{ script, reason }] = HIDDEN;
    world = await accountWorld({ runOn: 'cloud', change: withCheck }, { script });

    await world.checks();

    assert.ok(world.logs().includes(`=> ${check} refused: ${reason}\n`), world.logs());
  });
}

test('TC-cloud-names-outside-git-05 a run-task answer that was lost keeps its --started-by value', async () => {
  const result = await checksWith({ runOn: 'cloud' }, { 'ecs run-task': [answered(''), answered('')] });

  assert.equal(result.remote.noVerdict.startedBy, STARTED_BY);
  assert.ok(result.reason.endsWith(` A task may still run in the cloud: --started-by ${STARTED_BY}.`), result.reason);
});
