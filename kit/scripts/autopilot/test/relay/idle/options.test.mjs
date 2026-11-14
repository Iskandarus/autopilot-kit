import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { optionsOf } from '../../../relay.mjs';

const RELAY_DOC = join(import.meta.dirname, '..', '..', '..', '..', '..', 'docs', 'workflow', 'autopilot', 'relay.md');

test('TC-finish-in-flight-06 the idle limit defaults to 120 minutes, takes a whole number above 0 and is documented as minutes of silence', () => {
  assert.equal(optionsOf([]).sessionTimeoutMinutes, 120);
  assert.equal(optionsOf(['--session-timeout', '45']).sessionTimeoutMinutes, 45);
  assert.throws(() => optionsOf(['--session-timeout', '0']), /--session-timeout takes a whole number above 0/);
  assert.throws(() => optionsOf(['--session-timeout', 'abc']), /--session-timeout takes a whole number above 0/);

  const row = readFileSync(RELAY_DOC, 'utf8').split('\n').find((line) => line.startsWith('| `--session-timeout`'));
  assert.match(row, /minutes of silence/i);
  assert.match(row, /\| 120 \|$/);
});
