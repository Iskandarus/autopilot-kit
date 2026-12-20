import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { lowerPriority } from '../../process-tree/priority.mjs';
import { replaceRunner } from '../../shell.mjs';
import { useConfig } from '../../config/active.mjs';
import { readyChecks, runGate } from '../../gates.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { recorders, restore, twoChecks, validConfig } from './support.mjs';

let previous = null;

afterEach(() => restore(previous));

test('TC-low-priority-04 one line in total across a refused lowering of the process and a refused check that goes through runGate', () => {
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks()));
  const original = replaceRunner(null);
  replaceRunner(original);
  const { stderr, started } = recorders({ refuse: 'EACCES', refuseCheck: 'EACCES' });
  lowerPriority();
  runGate(readyChecks(root, ['api/app.py']), join(root, 'gate.log'));
  replaceRunner(original);
  useConfig(previous);
  previous = null;
  assert.equal(started.filter(({ priority }) => priority === 'belowNormal').length, 2);
  assert.equal(stderr.length, 1);
  assert.match(stderr[0], /EACCES/);
  assert.match(stderr[0], /lower the priority of this process/);
});
