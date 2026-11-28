import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { replacePriority } from '../../process-tree/priority.mjs';
import { closing, relayHarness, until } from '../relay/support.mjs';
import { restore, withPriority } from './support.mjs';

let harness;
let previous = null;

afterEach(async () => {
  restore(previous);
  previous = null;
  await harness.service.close();
});

async function relayWith(priority, { refuse } = {}) {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1) }, { closing: closing('nothing_left', 0) }] });
  if (priority) previous = withPriority(priority);
  const priorityCalls = [];
  const stderr = [];
  replacePriority({
    set: (pid, value) => {
      priorityCalls.push({ value, sessionsStarted: harness.calls().length });
      if (refuse) throw Object.assign(new Error('refused'), { code: refuse });
    },
    write: (line) => stderr.push(line),
  });
  const finished = harness.start({ batch: 2 });
  await until(() => harness.calls().length >= 2, 'two sessions');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;
  return { priorityCalls, stderr };
}

test('TC-low-priority-02 the relay lowers its priority once, before the first session, and not for the second', async () => {
  const { priorityCalls } = await relayWith();
  assert.ok(harness.calls().length >= 2);
  assert.deepEqual(priorityCalls, [{ value: 10, sessionsStarted: 0 }]);
});

test('TC-low-priority-03 the relay never lowers for "normal"', async () => {
  assert.deepEqual((await relayWith('normal')).priorityCalls, []);
});

test('TC-low-priority-03 the relay lowers for "belowNormal"', async () => {
  assert.deepEqual((await relayWith('belowNormal')).priorityCalls.map(({ value }) => value), [10]);
});

test('TC-low-priority-04 a refusal at the relay tells stderr once and the sessions still run', async () => {
  const { stderr } = await relayWith(undefined, { refuse: 'EACCES' });
  assert.ok(harness.calls().length >= 2);
  assert.equal(stderr.length, 1);
  assert.match(stderr[0], /EACCES/);
});
