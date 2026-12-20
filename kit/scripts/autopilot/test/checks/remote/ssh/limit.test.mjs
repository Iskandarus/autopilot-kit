import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { afterEach, mock, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { NODE_TEST, PYTEST } from '../../../steps/remote-gates/support.mjs';
import { modeWorld } from '../../../steps/run-on/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { readState } from '../../../resources/support.mjs';
import { failed, restoreRunner, runStep, tempLeft, twoCommits } from '../support.mjs';
import { DROPPED, SERVER, TO, created, dropped, exited, fakeSsh, forgetPlaces, running, useServer } from './support.mjs';

const MINUTE = 60 * 1000;

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

async function ranWith(script, { signal, at = 'look', clock = fakeClock() } = {}) {
  previous = useServer();
  forgetPlaces();
  const { root, a } = twoCommits();
  const signals = new EventEmitter();
  const fake = fakeSsh({ clock, script, onCall: ({ op }) => {
    if (signal && op === at) signals.emit(signal);
  } });
  const { json } = await runStep(['pytest -q', a], { root, clock, signals });
  assert.deepEqual(tempLeft(), []);
  return { json, fake, name: fake.calls[0].name, log: readFileSync(json.log, 'utf8') };
}

test('TC-ssh-server-04 a container that still runs 30 min after its start is stopped once, and its log is in the log', async () => {
  const { json, fake, log } = await ranWith({ look: [running] });

  assert.deepEqual([json.result, json.exitCode, json.taskLeft], ['timedOut', null, undefined]);
  const [stop, ...more] = fake.of('stop');
  assert.deepEqual([stop.at - fake.of('start')[0].at, more], [30 * MINUTE, []]);
  assert.deepEqual(fake.ops().slice(-2), ['stop', 'end']);
  assert.equal(log, '$ pytest -q\ncollected 12 items\n=> pytest -q timed out after 30 min (limit 30 min)\n\n');
});

test('TC-ssh-server-04 a container its own entrypoint ended at the limit timed out too', async () => {
  const line = 'autopilot-entrypoint: the limit of 1800 seconds was reached';
  const to = '2026-12-20T12:30:00.5Z';
  const own = await ranWith({ look: [...Array(5).fill(dropped), exited(124, { log: `collected\n${line}\n`, to })] });
  const command = await ranWith({ look: [exited(124, { log: 'my own 124\n' })] });

  assert.deepEqual([own.json.result, own.fake.of('stop').length], ['timedOut', 0]);
  assert.match(own.log, /the limit of 1800 seconds was reached\n=> pytest -q timed out after 30 min \(limit 30 min\)\n\n$/);
  assert.deepEqual([command.json.result, command.json.exitCode], ['fail', 124]);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
  test(`TC-ssh-server-04 a ${signal} while the container runs ends it and is refused as stopped`, async () => {
    const { json, fake } = await ranWith({ look: [running] }, { signal });

    assert.deepEqual([json.result, json.reason, json.stopped, json.taskLeft], ['refused', `Stopped by ${signal} before the check ended.`, true, undefined]);
    assert.deepEqual(fake.ops(), ['copy', 'start', 'look', 'end']);
  });
}

for (const [at, ops] of [['copy', ['copy', 'end']], ['start', ['copy', 'start', 'end']]]) {
  test(`a signal during the ${at} starts nothing more and ends what was sent`, async () => {
    const { json, fake } = await ranWith({}, { signal: 'SIGINT', at });

    assert.deepEqual([json.stopped, fake.ops()], [true, ops]);
  });
}

test('TC-ssh-server-04 a signal ends the gate, and nothing runs on this computer', async () => {
  const world = await modeWorld({ runOn: 'hybrid', change: (raw) => { raw.remote = { ...SERVER }; } });
  try {
    const fake = fakeSsh({ script: { look: [running] }, onCall: ({ op }) => {
      if (op === 'look') world.fake.signals.emit('SIGINT');
    } });

    const result = await world.checks();

    assert.equal(result.ok, false);
    assert.deepEqual(fake.ops(), ['copy', 'start', 'look', 'end']);
    assert.deepEqual(world.localRuns().filter((line) => line === PYTEST || line === NODE_TEST), []);
  } finally {
    await world.close();
  }
});

test('TC-ssh-server-04 an end that fails names the container that may still run', async () => {
  const signalled = await ranWith({ look: [running], end: dropped }, { signal: 'SIGINT' });
  const pastLimit = await ranWith({ look: [running], stop: dropped, end: dropped });

  assert.deepEqual([signalled.json.result, signalled.json.taskLeft], ['refused', signalled.name]);
  assert.deepEqual([pastLimit.json.result, pastLimit.json.taskLeft], ['timedOut', pastLimit.name]);
  assert.ok(pastLimit.log.includes(`(the log of the task could not be read: ${DROPPED})`), pastLimit.log);
});

const UNKNOWN = 'docker: error during connect: unexpected EOF';

test('TC-ssh-server-04 a docker run whose answer broke off names its container when the end fails too', async () => {
  const start = () => failed(1, UNKNOWN);
  const left = await ranWith({ start, end: dropped });
  const ended = await ranWith({ start });

  assert.deepEqual([left.json.result, left.json.reason, left.json.taskLeft], ['refused', UNKNOWN, left.name]);
  assert.deepEqual([ended.json.reason, ended.json.taskLeft], [UNKNOWN, undefined]);
});

test('TC-ssh-server-04 the place of a docker run whose answer broke off is kept for its limit and its clean-up, with no pull', async () => {
  const from = Date.now();
  await ranWith({ start: () => failed(1, UNKNOWN), end: dropped });

  const [{ until }] = readState(process.env.AUTOPILOT_RESOURCES_DIR);
  assert.ok(Date.parse(until) >= from + 43 * MINUTE && Date.parse(until) <= Date.now() + 43 * MINUTE, until);
});

for (const { name, start, atLeast } of [
  { name: 'a container that runs', start: undefined, atLeast: 12 },
  { name: 'a start whose answer was lost', start: dropped, atLeast: 32 },
]) {
  test(`TC-ssh-server-03 the place of ${name} is marked anew after each failed look past the limit, for another look, the stop and the end`, async () => {
    const dir = process.env.AUTOPILOT_RESOURCES_DIR;
    const clock = fakeClock();
    const from = Date.now();
    const at = () => from + clock.now();
    const left = [];
    mock.timers.enable({ apis: ['Date'], now: from });
    try {
      await ranWith({ ...(start ? { start } : {}), look: (call) => {
        mock.timers.setTime(at());
        if (clock.now() < 30 * MINUTE - 10 * 1000) return running(call);
        left.push((Date.parse(readState(dir)[0].until) - at()) / MINUTE);
        clock.wait(5 * MINUTE);
        mock.timers.setTime(at());
        return dropped();
      } }, { clock });
    } finally {
      mock.timers.reset();
    }
    assert.equal(left.length, 6);
    assert.ok(left.every((minutes) => minutes >= atLeast), left.join(', '));
  });
}

test('TC-ssh-server-04 a container that ended with 0 and no moment of its start is no pass', async () => {
  const { json, log, name } = await ranWith({ look: [exited(0, { from: '0001-01-01T00:00:00Z', to: TO })] });

  assert.deepEqual([json.result, json.exitCode, json.taskLeft], ['refused', null, undefined]);
  assert.equal(json.reason, 'The container ended with 0 and no moment of its start, so the check never ran.');
  assert.ok(log.includes('12 passed\n'), `${name}: ${log}`);
});

for (const { name, code, why } of [
  { name: 'with no node', code: 127, why: 'No such file or directory' },
  { name: 'for another processor', code: 1, why: 'Exec format error' },
  { name: 'whose node may not be run', code: 126, why: 'Permission denied' },
]) {
  const line = `[FATAL tini (7)] exec node failed: ${why}`;

  test(`TC-ssh-server-02 an image ${name} gives no verdict`, async () => {
    const { json } = await ranWith({ look: [exited(code, { log: `${line}\n` })] });

    assert.deepEqual([json.result, json.exitCode, json.reason], ['refused', null, `The node of the image could not be started: ${line}`]);
  });

  test(`TC-ssh-server-02 a command that ends with ${code} and has the line of an image ${name} beside another one fails`, async () => {
    const { json } = await ranWith({ look: [exited(code, { log: `collected\n${line}\n` })] });

    assert.deepEqual([json.result, json.exitCode], ['fail', code]);
  });
}

test('an end that fails after the container was seen to end is a note in the log and names nothing that runs', async () => {
  const { json, name, log } = await ranWith({ end: dropped });

  assert.deepEqual([json.result, json.taskLeft], ['pass', undefined]);
  assert.ok(log.includes(`(the container ${name} with its folder could not be removed from the server: ${DROPPED})\n`), log);
});

test('TC-ssh-server-04 a container that ran out of memory fails with 137, and the log says so', async () => {
  const { json, log } = await ranWith({ look: [exited(137, { log: 'collected\n', outOfMemory: true })] });

  assert.deepEqual([json.result, json.exitCode], ['fail', 137]);
  assert.match(log, /collected\n\(the container ran out of its memory of 16384 MiB\)\n=> pytest -q failed with 137\n\n$/);
});

test('a container that was made and never ran by the limit gives no verdict', async () => {
  const { json, fake } = await ranWith({ start: dropped, look: [created] });

  assert.deepEqual([json.result, json.reason], ['refused', 'The container had not started by the limit of 30 min, so the check never ran.']);
  assert.deepEqual(fake.ops().slice(-2), ['look', 'end']);
});
