import { queueFolder, readState, request } from '../support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';

test('a state file that is not JSON stops the queue with an error and is left as it was', () => {
  const dir = queueFolder();
  const file = join(dir, 'resources-in-use.json');
  writeFileSync(file, '[{"resource": "cpu", "holder": "half');
  const queue = openQueue({ dir, watch: null });
  assert.throws(() => queue.enqueue(request('A')), /is not JSON/);
  assert.equal(readFileSync(file, 'utf8'), '[{"resource": "cpu", "holder": "half');
  assert.deepEqual(readdirSync(dir), ['resources-in-use.json']);
});

test('a lock left by a process that is gone is taken over', () => {
  const dir = queueFolder();
  const gone = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
  writeFileSync(join(dir, 'resources-in-use.json.lock'), JSON.stringify({ pid: gone }));
  const queue = openQueue({ dir, watch: null });
  const place = queue.enqueue(request('A', { exclusive: false }));
  assert.equal(place.state, 'holding');
  assert.deepEqual(readState(dir).map((entry) => entry.holder), ['A']);
  assert.deepEqual(readdirSync(dir).sort(), ['resources-history.jsonl', 'resources-in-use.json']);
});
