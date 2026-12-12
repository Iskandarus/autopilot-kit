import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { replacePriority } from '../../process-tree/priority.mjs';
import { runStep } from '../../skill.mjs';
import { closing, relayHarness, until } from '../relay/support.mjs';
import { restore } from './support.mjs';

let harness;

afterEach(async () => {
  restore(null);
  await harness?.service.close();
});

test('TC-low-priority-04 one line in total across a refused check and a relay session in the same process', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1) }, { closing: closing('nothing_left', 0) }] });
  const stderr = [];
  replacePriority({ get: () => 0, set: () => { throw Object.assign(new Error('refused'), { code: 'EACCES' }); }, write: (line) => stderr.push(line) });
  await runStep('baseline', {}, [], { baseline: () => ({ ok: true }) });
  assert.equal(stderr.length, 0);
  const finished = harness.start({ batch: 2 });
  await until(() => harness.calls().length >= 2, 'two sessions');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;
  assert.equal(stderr.length, 1);
  assert.match(stderr[0], /EACCES/);
});
