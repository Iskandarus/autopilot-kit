import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openHistory, recentRuns } from '../../../heavy/history/store.mjs';
import { runLines } from '../../resources/history/lines.mjs';
import { MINUTE, check, entry, recordRun, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

test('a check keeps only its last 20 entries, in order', () => {
  const history = openHistory({ dir: join(folder, 'trim') });
  const node = check('unit');
  for (let minutes = 1; minutes <= 25; minutes += 1) recordRun(history, node, entry('passed', minutes));
  const kept = recentRuns(runLines(join(folder, 'trim')).filter(({ event }) => event === 'finished')).map((run) => run.ms);
  assert.deepEqual(kept, Array.from({ length: 20 }, (_, index) => (index + 6) * MINUTE));
});

test('two checks with the same name and other args keep separate histories', () => {
  const history = openHistory({ dir: join(folder, 'separate') });
  const whole = check('unit', 30, 'node', ['--test']);
  const single = check('unit', 30, 'node', ['--test', 'a.mjs']);
  recordRun(history, whole, entry('passed', 28));
  assert.equal(history.limit(whole, 30 * MINUTE), 35 * MINUTE);
  assert.equal(history.limit(single, 30 * MINUTE), 30 * MINUTE);
});

test('stopped and cut runs leave the passes before them in the window of the limits', () => {
  const history = openHistory({ dir: join(folder, 'window') });
  const node = check('unit');
  recordRun(history, node, entry('passed', 28));
  for (let index = 0; index < 20; index += 1) recordRun(history, node, entry(index % 2 === 0 ? 'stopped' : 'overLimit', 1));
  const reread = openHistory({ dir: join(folder, 'window') });
  assert.deepEqual([reread.limit(node, 30 * MINUTE), reread.claim(node, 35 * MINUTE)], [35 * MINUTE, 35]);
});
