import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { runStep } from '../../skill.mjs';
import { recorders, restore } from './support.mjs';

afterEach(() => restore(null));

const table = { ready: () => ({ ok: true }), next: () => ({ ok: true }) };

test('TC-checks-only-lowered-04 a step at priority 10 sets 0 once and a step at 0 or -7 sets nothing', async () => {
  for (const step of ['ready', 'next']) {
    const lowered = recorders({ current: 10 });
    await runStep(step, {}, [], table);
    assert.deepEqual(lowered.log, ['priority(0)'], step);
    for (const current of [0, -7]) {
      const kept = recorders({ current });
      await runStep(step, {}, [], table);
      assert.deepEqual(kept.log, [], `${step} ${current}`);
    }
  }
});

test('TC-checks-only-lowered-04 a refused raise goes on with the same result and writes no line', async () => {
  const expected = await runStep('ready', {}, [], table);
  const refused = recorders({ current: 10, refuse: 'EACCES' });
  assert.deepEqual(await runStep('ready', {}, [], table), expected);
  assert.deepEqual(refused.log, ['priority(0)']);
  assert.deepEqual(refused.stderr, []);
});

test('TC-checks-only-lowered-06 qa-folder at priority 10 sets nothing, so the builds it runs stay below normal', async () => {
  const kept = recorders({ current: 10 });
  const result = await runStep('qa-folder', {}, [], { 'qa-folder': () => ({ ok: true }) });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(kept.log, []);
});
