import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, test } from 'node:test';
import { HOLDER } from '../../../steps/ready/support.mjs';
import { openQueue } from '../../../../resources/queue.mjs';
import { PYTEST } from '../../../steps/remote-gates/support.mjs';
import { modeWorld } from '../../../steps/run-on/support.mjs';
import { restoreRunner } from '../support.mjs';
import { COMMAND, MINUTE, PLACE, cutOff, ended, probed, proofOf, restoreWorld, watchScript } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'];
const passing = (call) => ended(0, `${proofOf(call).start}12 passed\n${proofOf(call).end(0)}`);
const failing = (call) => ended(0, `${proofOf(call).start}1 failed\n${proofOf(call).end(3)}`);
const broken = (message) => () => { throw new Error(message); };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
  restoreWorld();
  restoreRunner();
});

/** A script that runs until its signal aborts, `signals` sending `name` once it has started, what it saw going into `order`. */
const untilSignal = (signals, name, order = []) => (call) => new Promise((resolve) => {
  call.signal.addEventListener('abort', () => {
    order.push(`aborted by ${call.signal.reason}`);
    resolve(ended(null, proofOf(call).start));
  });
  signals.emit(name);
});

for (const name of SIGNALS) {
  test(`TC-own-cloud-script-04 a ${name} aborts the script first, then ends it once by its id, and the answer is stopped`, async () => {
    const signals = new EventEmitter();
    const order = [];
    const end = () => {
      order.push('end');
      return ended(0);
    };

    const { json, calls, left } = await probed({ signals, answers: { run: untilSignal(signals, name, order), end } });

    assert.deepEqual(order, [`aborted by ${name}`, 'end']);
    assert.deepEqual([json.result, json.stopped, json.reason, json.taskLeft], ['refused', true, `Stopped by ${name} before the check ended.`, undefined]);
    assert.deepEqual(calls.map(({ action, timeoutMs, signal }) => [action, timeoutMs, signal?.aborted]), [['run', 40 * MINUTE, true], ['end', 300000, undefined]]);
    assert.equal(calls[0].env.AUTOPILOT_RUN_ID, calls[1].env.AUTOPILOT_RUN_ID);
    assert.deepEqual(left, []);
  });

  test(`TC-own-cloud-script-04 a gate in hybrid that a ${name} ends runs nothing here`, async (t) => {
    world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...COMMAND }; } });
    const signals = new EventEmitter();
    world.context.remoteClock = { ...world.context.remoteClock, signals };
    const { calls, unwrap } = watchScript({ run: untilSignal(signals, name) });
    t.after(unwrap);

    const result = await world.checks();

    assert.equal(result.ok, false);
    assert.ok(!world.localRuns().includes(PYTEST), JSON.stringify(result));
    assert.deepEqual(calls.map(({ action }) => action), ['run', 'end']);
  });
}

test('TC-own-cloud-script-04 whatever the run answers, the clean-up is called once with the id of the run', async () => {
  for (const run of [passing, failing, () => ended(1), (call) => cutOff(proofOf(call).start), broken('it broke')]) {
    const { calls, left } = await probed({ answers: { run } });

    assert.deepEqual(calls.map(({ action, timeoutMs }) => [action, timeoutMs]), [['run', 40 * MINUTE], ['end', 300000]]);
    assert.equal(calls[0].env.AUTOPILOT_RUN_ID, calls[1].env.AUTOPILOT_RUN_ID);
    assert.deepEqual(left, []);
  }
});

const LAST_LINE = 'server 42 still runs';
const ENDS = [
  { name: 'ends with 1', end: () => ended(1, 'looking\n', `${LAST_LINE}\n`) },
  { name: 'is past its 5 minutes', end: () => cutOff('looking\n', `${LAST_LINE}\n`) },
];
const VERDICTS = [
  { verdict: 'pass', run: passing, exitCode: 0 },
  { verdict: 'fail', run: failing, exitCode: 3 },
  { verdict: 'refused', run: () => ended(1), exitCode: null },
];

for (const { name, end } of ENDS) {
  for (const { verdict, run, exitCode } of VERDICTS) {
    test(`TC-own-cloud-script-04 a clean-up that ${name} names the run in taskLeft, keeps its place and leaves a ${verdict} as it is`, async () => {
      const { json, log, calls, left } = await probed({ answers: { run, end } });

      const id = calls[0].env.AUTOPILOT_RUN_ID;
      assert.deepEqual([json.result, json.exitCode, json.taskLeft], [verdict, exitCode, id]);
      assert.match(log, new RegExp(`\\n\\(the clean-up of the script .*: ${LAST_LINE}\\)\\n=> probe `));
      assert.deepEqual(left.map((place) => [place.resource, place.left]), [[PLACE, id]]);
    });
  }
}

test('a clean-up that cannot be called names the run too', async () => {
  const { json, log, calls } = await probed({ answers: { run: passing, end: broken('no supervisor') } });

  assert.deepEqual([json.result, json.taskLeft], ['pass', calls[0].env.AUTOPILOT_RUN_ID]);
  assert.match(log, /no supervisor/);
});

test('TC-own-cloud-script-04 the place stays through the whole clean-up of a script that ran to its cap', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
  let held = null;
  const run = (call) => {
    t.mock.timers.tick(40 * MINUTE);
    return cutOff(proofOf(call).start);
  };
  const end = ({ env }) => {
    t.mock.timers.tick(5 * MINUTE);
    held = openQueue().list().some(({ cloudTask }) => cloudTask === env.AUTOPILOT_RUN_ID);
    return cutOff('', `${LAST_LINE}\n`);
  };

  const { json, calls, left } = await probed({ check: { timeoutMinutes: 30 }, answers: { run, end } });

  assert.deepEqual([json.result, json.taskLeft, held], ['timedOut', calls[0].env.AUTOPILOT_RUN_ID, true]);
  assert.deepEqual(left.map((place) => [place.resource, place.left]), [[PLACE, json.taskLeft]]);
});

const tooLong = () => Object.assign(new Error('spawn ENAMETOOLONG'), { code: 'ENAMETOOLONG', syscall: 'spawn' });

for (const { name, answer, reason } of [
  { name: 'could not be found', answer: () => ended(null, '', 'spawn nope ENOENT\n'), reason: 'the script could not be started: spawn nope ENOENT' },
  { name: 'the system refused to start', answer: () => { throw tooLong(); }, reason: 'the script could not be started: spawn ENAMETOOLONG' },
]) {
  test(`TC-own-cloud-script-04 a script that ${name} leaves nothing behind, though its clean-up could not start either`, async () => {
    const { json, calls, left } = await probed({ answers: { run: answer, end: answer } });

    assert.deepEqual([json.result, json.reason, json.taskLeft, left], ['refused', reason, undefined, []]);
    assert.deepEqual(calls.map(({ action }) => action), ['run', 'end']);
  });
}

test('TC-own-cloud-script-04 a clean-up that ends with 0 leaves nothing, also when a process it started holds its output', async () => {
  const { json, left } = await probed({ answers: { run: passing, end: () => ({ ...ended(0, '', 'no process holding the output open was found under the check with pid 7, so none was ended\n'), ok: false }) } });

  assert.deepEqual([json.result, json.taskLeft, left], ['pass', undefined, []]);
});
