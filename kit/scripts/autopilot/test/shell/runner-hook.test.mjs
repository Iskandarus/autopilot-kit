import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replacePause, replaceRunner, run, runAsync, wrapRunner } from '../../shell.mjs';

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

test('TC-runner-hook-03 a wrapper passing through sees every retry and the pauses are the kit own', () => {
  const pauses = [];
  const record = [];
  let calls = 0;
  const previous = replaceRunner(() => ((calls += 1) <= 2 ? limited : ok('done')));
  const unwrap = wrapRunner(recording('W', record));
  const previousPause = replacePause((ms) => pauses.push(ms));
  try {
    const result = run('gh', ['api', 'x']);
    assert.equal(result.ok, true);
    assert.equal(record.length, 3);
    assert.deepEqual(pauses, [60000, 120000]);
  } finally {
    replacePause(previousPause);
    unwrap();
    replaceRunner(previous);
  }
});

test('TC-runner-hook-03 a replaceRunner fake alone still waits for nothing', () => {
  let calls = 0;
  const previous = replaceRunner(() => ((calls += 1) <= 2 ? limited : ok('done')));
  try {
    assert.equal(run('gh', ['api', 'x']).ok, true);
    assert.equal(calls, 3);
  } finally {
    replaceRunner(previous);
  }
});

test('TC-runner-hook-04 runAsync goes through the wrapper too', async () => {
  const record = [];
  const previous = replaceRunner(() => ok('base'));
  const unwrap = wrapRunner((next, command, args, options) => {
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
