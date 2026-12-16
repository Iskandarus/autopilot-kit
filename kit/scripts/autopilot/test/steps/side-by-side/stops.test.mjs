import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { HOLDER, ISSUE, MINUTE } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { GATES } from '../run-on/support.mjs';
import { E2E, HEAVY, RUFF, butForm, cloudLines, drive, sideWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const FAILING = { minutes: { [PYTEST]: 3, [NODE_TEST]: 12, [E2E]: 9 }, exits: { [PYTEST]: [1, 0] } };
const MAIN = '5e1f00d';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const gate = (name) => GATES.find((each) => each.gate === name);
const taskOf = (name) => world.tasks.find((task) => task.name === name);
const inOrder = (names) => [...names].sort((one, other) => HEAVY.indexOf(one) - HEAVY.indexOf(other));
const startedNames = () => inOrder(world.tasks.map((task) => task.name));
const stoppedTasks = () => world.fake.of('ecs stop-task').map((call) => call.args[call.args.indexOf('--task') + 1]).sort();
const verdictOf = (name) => world.fake.of('ecs describe-tasks').find((call) => call.args.includes(taskOf(name).arn) && call.answer.stdout.includes('"STOPPED"'));
const endsOf = (place, names) => names.map((name) => cloudLines(world).find((line) => line.event === 'ended' && line.what === place(name))?.outcome);

for (const { name, assertGate } of [
  {
    name: 'ready',
    assertGate: (result) => {
      const log = join(world.github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`);
      assert.deepEqual(result, { ok: false, reason: `Failed on the branch head: ${PYTEST}. The output is in ${log}. Fix on the branch and call ready again.`, timedOut: [], remote: { ran: [PYTEST], fellBack: [] } });
      assert.deepEqual(world.service.state.cards, []);
      const lines = world.logText().split('\n');
      assert.deepEqual([NODE_TEST, E2E].map((check) => lines.filter((line) => line === `(${check} was stopped, as ${PYTEST} failed)`).length), [1, 1]);
    },
  },
  {
    name: 'baseline',
    assertGate: (result) => {
      assert.deepEqual([result.ok, result.result, result.failures], [false, 'fail', [PYTEST]]);
      assert.ok(world.state().baselineRed.startsWith(MAIN), world.state().baselineRed);
      assert.equal(world.service.state.notices.length, 1);
      assert.ok(world.service.state.notices[0].text.includes(PYTEST), world.service.state.notices[0].text);
    },
  },
]) {
  test(`TC-cloud-checks-side-by-side-04 ${name} with cloudAtOnce 3 stops the other two checks once pytest -q fails`, async () => {
    world = await sideWorld({ atOnce: 3 }, { cloud: FAILING });

    const result = await drive(world, gate(name).call(world));

    assertGate(result);
    assert.deepEqual(stoppedTasks(), [taskOf(NODE_TEST).arn, taskOf(E2E).arn].sort());
    assert.deepEqual(world.fake.of('ecs stop-task').map(({ at }) => at), [verdictOf(PYTEST).at, verdictOf(PYTEST).at]);
    assert.equal(verdictOf(PYTEST).at, 3 * MINUTE);
    assert.deepEqual(endsOf(gate(name).place, HEAVY), ['failed', 'stopped', 'stopped']);
    assert.equal(world.fake.of('ecs run-task').length, 3);
  });

  test(`TC-cloud-checks-side-by-side-04 ${name} with cloudAtOnce 2 never starts node --test e2e once pytest -q fails`, async () => {
    world = await sideWorld({ atOnce: 2 }, { cloud: FAILING });

    const result = await drive(world, gate(name).call(world));

    assert.equal(result.ok, false);
    assert.deepEqual(startedNames(), [PYTEST, NODE_TEST]);
    assert.deepEqual(stoppedTasks(), [taskOf(NODE_TEST).arn]);
    assert.deepEqual(endsOf(gate(name).place, [PYTEST, NODE_TEST, E2E]), ['failed', 'stopped', undefined]);
  });
}

test('TC-cloud-checks-side-by-side-04 checks N with cloudAtOnce 3 lets all three end, records each, and ready sends only pytest -q again', async () => {
  world = await sideWorld({ atOnce: 3 }, { cloud: FAILING });

  const result = await drive(world, world.checks());

  const record = world.record();
  assert.deepEqual([result.ok, result.reason], [false, `Failed on the worktree head: ${PYTEST}. The output is in ${record.log}. Fix on the branch, commit and run checks again.`]);
  assert.deepEqual(world.fake.of('ecs stop-task'), []);
  assert.deepEqual(butForm(record.checks).filter(({ remote }) => remote).map(({ name, exitCode }) => [name, exitCode]), [[PYTEST, 1], [NODE_TEST, 0], [E2E, 0]]);
  assert.deepEqual(endsOf(gate('checks N').place, HEAVY), ['failed', 'done', 'done']);

  const again = await drive(world, world.ready());

  assert.equal(again.ok, true, again.reason);
  assert.deepEqual(butForm(again.reused).map(({ name }) => name), [RUFF, NODE_TEST, E2E]);
  assert.deepEqual(inOrder(world.tasks.slice(0, 3).map((task) => task.name)), HEAVY);
  assert.deepEqual(world.tasks.slice(3).map((task) => task.name), [PYTEST]);
});
