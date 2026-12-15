import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openHistory } from '../../../heavy/history/store.mjs';
import { MINUTE, check, entry, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

test('a check keeps only its last 20 entries, in order', () => {
  const history = openHistory(join(folder, 'trim', 'history.json'));
  const node = check('unit');
  for (let minutes = 1; minutes <= 25; minutes += 1) history.record(node, entry('passed', minutes));
  const kept = openHistory(join(folder, 'trim', 'history.json')).runs(node).map((kept) => kept.ms);
  assert.deepEqual(kept, Array.from({ length: 20 }, (_, index) => (index + 6) * MINUTE));
});

test('two checks with the same name and other args keep separate histories', () => {
  const history = openHistory(join(folder, 'separate', 'history.json'));
  const whole = check('unit', 30, 'node', ['--test']);
  const single = check('unit', 30, 'node', ['--test', 'a.mjs']);
  history.record(whole, entry('passed', 28));
  assert.equal(history.limit(whole, 30 * MINUTE), 35 * MINUTE);
  assert.equal(history.limit(single, 30 * MINUTE), 30 * MINUTE);
});
