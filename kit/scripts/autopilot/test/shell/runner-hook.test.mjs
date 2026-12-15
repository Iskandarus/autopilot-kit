import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceRunner, run, runAsync, wrapRunner } from '../../shell.mjs';

const ok = (stdout) => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
const limited = { ok: false, status: 1, timedOut: false, stdout: '', stderr: 'API rate limit exceeded' };

const recording = (name, record) => (next, command, args, options) => {
  record.push(name);
  return next(command, args, options);
};

test('TC-runner-hook-01 wrappers nest in the order added and unwrap one by one', () => {
  const record = [];
  const previous = replaceRunner(() => {
    record.push('base');
    return ok('x');
  });
  const unwrapA = wrapRunner(recording('A', record));
  const unwrapB = wrapRunner(recording('B', record));
  try {
    assert.equal(run('git', ['status']).stdout, 'x');
    assert.deepEqual(record, ['A', 'B', 'base']);
    record.length = 0;
    unwrapB();
    run('git', ['status']);
    assert.deepEqual(record, ['A', 'base']);
    record.length = 0;
    unwrapA();
    assert.equal(run('git', ['status']).stdout, 'x');
    assert.deepEqual(record, ['base']);
  } finally {
    unwrapA();
    unwrapB();
    replaceRunner(previous);
  }
});

test('TC-runner-hook-02 wrappers unwrap out of order and a second unwrap changes nothing', () => {
  const record = [];
  const previous = replaceRunner(() => {
    record.push('base');
    return ok('x');
  });
  const unwrapA = wrapRunner(recording('A', record));
  const unwrapB = wrapRunner(recording('B', record));
  try {
    unwrapA();
    run('git', ['status']);
    assert.deepEqual(record, ['B', 'base']);
    unwrapB();
    unwrapB();
    unwrapA();
    record.length = 0;
    run('git', ['status']);
    assert.deepEqual(record, ['base']);
  } finally {
    unwrapA();
    unwrapB();
    replaceRunner(previous);
  }
});

const settle = () => new Promise((done) => setImmediate(done));

test('TC-runner-hook-03 a wrapper over the real runner keeps the kit waits of 60 s and 120 s', async () => {
  let calls = 0;
  const waits = [];
  const unwrap = wrapRunner(() => ((calls += 1) <= 2 ? limited : ok('done')));
  mock.timers.enable({ apis: ['setTimeout'] });
  const fakeClock = globalThis.setTimeout;
  const setTimer = mock.method(globalThis, 'setTimeout', (action, ms) => {
    waits.push(ms);
    return fakeClock(action, ms);
  });
  try {
    const pending = runAsync('gh', ['api', 'x']);
    await settle();
    mock.timers.tick(60000);
    await settle();
    mock.timers.tick(120000);
    const result = await pending;
    assert.deepEqual(waits, [60000, 120000]);
    assert.equal(calls, 3);
    assert.equal(result.ok, true);
  } finally {
    setTimer.mock.restore();
    mock.timers.reset();
    unwrap();
  }
});

test('TC-runner-hook-03 a replaceRunner fake alone sets no timer and the third call is ok', async () => {
  let calls = 0;
  const waits = [];
  const previous = replaceRunner(() => ((calls += 1) <= 2 ? limited : ok('done')));
  mock.timers.enable({ apis: ['setTimeout'] });
  const setTimer = mock.method(globalThis, 'setTimeout', (action, ms) => {
    waits.push(ms);
    action();
  });
  try {
    const result = await runAsync('gh', ['api', 'x']);
    assert.deepEqual(waits, []);
    assert.equal(calls, 3);
    assert.equal(result.ok, true);
  } finally {
    setTimer.mock.restore();
    mock.timers.reset();
    replaceRunner(previous);
  }
});

test('TC-runner-hook-04 runAsync goes through the wrapper too', async () => {
  const record = [];
  const previous = replaceRunner(() => ok('base'));
  const unwrap = wrapRunner((_next, command) => {
    record.push(command);
    return ok('wrapped');
  });
  try {
    const result = await runAsync('gh', ['api', 'x']);
    assert.deepEqual(record, ['gh']);
    assert.equal(result.stdout, 'wrapped');
  } finally {
    unwrap();
    replaceRunner(previous);
  }
});
