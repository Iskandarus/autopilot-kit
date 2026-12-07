import { queueFolder, readHistory, readState } from '../support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RESOURCES = fileURLToPath(new URL('../../../resources/resources.mjs', import.meta.url));

const runFailing = (dir) => spawnSync(process.execPath, [RESOURCES, 'run', 'cpu', '--holder', 'cli', '--what', 't', '--', 'node', '-e', 'process.exit(3)'], {
  env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir },
  encoding: 'utf8',
  windowsHide: true,
});

test('TC-one-attempt-06 a real run that fails exits with its code, leaves the state empty, and the same run again is marked retryOf', () => {
  const dir = queueFolder();
  const first = runFailing(dir);
  assert.equal(first.status, 3, first.stderr);
  assert.deepEqual(readState(dir), []);
  const lines = readHistory(dir);
  assert.deepEqual(lines.map((line) => line.event), ['joined', 'admitted', 'ended']);
  assert.equal(lines.at(-1).outcome, 'failed');
  assert.equal(lines[0].retryOf, undefined);

  const second = runFailing(dir);
  assert.equal(second.status, 3, second.stderr);
  const joined = readHistory(dir).filter((line) => line.event === 'joined');
  assert.equal(joined[1].retryOf, lines[0].key);
});
