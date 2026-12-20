import { HOME } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { readLimits } from '../../parallel/limits.mjs';

const LIMITS = join(HOME, '.claude', 'autopilot-limits.json');

afterEach(() => rmSync(LIMITS, { force: true }));

test('TC-limits-ask-02 a limits file that is no JSON reads as unknown, with nothing low and the reason', () => {
  writeFileSync(LIMITS, '{not json');

  const limits = readLimits();

  assert.equal(limits.known, false);
  assert.deepEqual(limits.low, []);
  assert.deepEqual(limits.lowWindows, []);
  assert.deepEqual(limits.left, {});
  assert.equal(limits.reason, 'The limits file is not readable.');
});

test('TC-limits-ask-02 with no limits file the limits read as unknown too, with the reason that names the status line', () => {
  const limits = readLimits();

  assert.equal(limits.known, false);
  assert.match(limits.reason, /^No limits yet: /);
});
