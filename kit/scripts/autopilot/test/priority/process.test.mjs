import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { runGate } from '../../gates.mjs';
import { lowerPriority, replacePriority } from '../../process-tree/priority.mjs';
import { replaceRunner } from '../../shell.mjs';
import { restore, twoChecks, validConfig } from './support.mjs';

let previous = null;

afterEach(() => restore(previous));

test('TC-low-priority-04 one line in total across two gates and a later lowering of the same process', () => {
  const { root } = mainFolder();
  previous = useConfig(validConfig(twoChecks()));
  const stderr = [];
  replacePriority({ set: () => { throw Object.assign(new Error('refused'), { code: 'EACCES' }); }, write: (line) => stderr.push(line) });
  replaceRunner(() => ({ ok: true, status: 0, timedOut: false, stdout: '', stderr: '' }));
  const checks = [{ name: 'a', command: 'check1', args: [], cwd: root, timeoutMs: 1000 }];
  runGate(checks, join(root, 'g.log'));
  runGate(checks, join(root, 'g.log'));
  lowerPriority('belowNormal');
  assert.equal(stderr.length, 1);
});
