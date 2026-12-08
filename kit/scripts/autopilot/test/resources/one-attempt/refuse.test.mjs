import { queueFolder, readHistory, readState } from '../support.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { main } from '../../../resources/resources.mjs';
import { runQueued } from '../../../resources/run.mjs';
import { setup } from '../support.mjs';

function exitingLaunch(launched) {
  return (...call) => {
    launched.push(call);
    const child = new EventEmitter();
    setImmediate(() => child.emit('exit', 0));
    return child;
  };
}

async function cli(dir, argv, extra = {}) {
  const err = [];
  const launched = [];
  const code = await main(argv, { dir, watch: null, out: () => {}, err: (text) => err.push(text), launch: exitingLaunch(launched), ...extra });
  return { code, err: err.join('\n'), launched };
}

const COMMAND = ['--holder', 'a', '--', 'node', '-e', '1'];

for (const [name, argv] of [['--retry', ['run', 'cpu', '--retry', '2', ...COMMAND]], ['--then', ['run', 'cpu', '--then', 'node', '-e', '2', '--', 'node', '-e', '1']]]) {
  test(`TC-one-attempt-02 run with ${name} on an exclusive cpu place exits 2 naming one attempt and cpu, and joins nothing`, async () => {
    const dir = queueFolder();
    const result = await cli(dir, argv);
    assert.equal(result.code, 2);
    assert.match(result.err, /one attempt/);
    assert.match(result.err, /cpu/);
    assert.deepEqual(result.launched, []);
    assert.deepEqual(readState(dir), []);
    assert.deepEqual(readHistory(dir), []);
  });
}

test('TC-one-attempt-02 runQueued given a second command on cpu throws and launches none', async () => {
  const { dir, queue } = setup();
  const launched = [];
  await assert.rejects(
    runQueued({ place: { resource: 'cpu', exclusive: true, holder: 'a' }, command: 'node', args: ['-e', '1'], then: [['node', '-e', '2']] }, { queue, launch: exitingLaunch(launched) }),
    /one attempt/,
  );
  assert.deepEqual(launched, []);
  assert.deepEqual(readHistory(dir), []);
});

test('TC-one-attempt-03 an exclusive cpu place is one attempt, a shared cpu place and the other resources get the plain usage error', async () => {
  const refused = await cli(queueFolder(), ['run', 'cpu', '--retry', '2', ...COMMAND]);
  assert.match(refused.err, /one attempt/);
  for (const argv of [['run', 'cpu', '--shared'], ['run', 'emulator-5554'], ['run', 'port:8080'], ['run', 'mouse-keyboard']]) {
    const result = await cli(queueFolder(), [...argv, '--retry', '2', ...COMMAND]);
    assert.equal(result.code, 2);
    assert.match(result.err, /unknown option or missing value: --retry/);
    assert.doesNotMatch(result.err, /one attempt/);
  }
});

test('TC-one-attempt-03 with the queue option oneAttempt an exclusive emulator-5554 place is one attempt and cpu is not', async () => {
  const options = { oneAttempt: ['emulator-5554'] };
  const emulator = await cli(queueFolder(), ['run', 'emulator-5554', '--retry', '2', ...COMMAND], options);
  assert.equal(emulator.code, 2);
  assert.match(emulator.err, /one attempt/);
  assert.match(emulator.err, /emulator-5554/);
  const cpu = await cli(queueFolder(), ['run', 'cpu', '--retry', '2', ...COMMAND], options);
  assert.match(cpu.err, /unknown option or missing value: --retry/);
  assert.doesNotMatch(cpu.err, /one attempt/);
});
