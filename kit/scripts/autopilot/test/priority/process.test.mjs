import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { replaceRunner } from '../../shell.mjs';
import { useConfig } from '../../config/active.mjs';
import { readyChecks, runGate } from '../../gates.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { closing, relayHarness, until } from '../relay/support.mjs';
import { recorders, restore, twoChecks, validConfig } from './support.mjs';

let harness;
let previous = null;

afterEach(async () => {
  restore(previous);
  await harness?.service.close();
});

test('TC-low-priority-04 one line in total across a refused check that goes through runGate and a relay session lowered in the same process', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1) }, { closing: closing('nothing_left', 0) }] });
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks()));
  const relayRunner = replaceRunner(null);
  replaceRunner(relayRunner);
  const { stderr, started } = recorders({ refuse: 'EACCES', refuseCheck: 'EACCES' });
  runGate(readyChecks(root, ['api/app.py']), join(root, 'gate.log'));
  replaceRunner(relayRunner);
  useConfig(previous);
  previous = null;
  assert.equal(started.filter(({ priority }) => priority === 'belowNormal').length, 2);
  assert.equal(stderr.length, 1);
  assert.match(stderr[0], /EACCES/);
  const finished = harness.start({ batch: 2 });
  await until(() => harness.calls().length >= 2, 'two sessions');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;
  assert.equal(stderr.length, 1);
  assert.match(stderr[0], /EACCES/);
});
