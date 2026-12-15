import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { historyKey, openHistory, recentRuns } from '../../../heavy/history/store.mjs';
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
  assert.deepEqual([reread.limit(node, 30 * MINUTE), reread.claim(node, 60 * MINUTE)], [35 * MINUTE, 35]);
});

test('the older history.json still counts while the one history holds only stopped and cut runs of the check', () => {
  const dir = join(folder, 'older-uncounted');
  const older = join(dir, 'history.json');
  const node = check('unit');
  mkdirSync(dir, { recursive: true });
  writeFileSync(older, JSON.stringify({ [historyKey(node)]: [entry('passed', 28)] }));
  recordRun(openHistory({ dir, older }), node, entry('stopped', 1));
  recordRun(openHistory({ dir, older }), node, entry('overLimit', 1));
  assert.equal(openHistory({ dir, older }).limit(node, 30 * MINUTE), 35 * MINUTE);
});
