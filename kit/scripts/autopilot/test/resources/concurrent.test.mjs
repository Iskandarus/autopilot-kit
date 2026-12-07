import { queueFolder, readHistory, readState } from './support.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const JOIN_AT = fileURLToPath(new URL('./join-at.mjs', import.meta.url));
const ROUNDS = 20;
const START_DELAY_MS = 500;

function joinAt(dir, startAt, holder) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [JOIN_AT, String(startAt), 'join', 'cpu', '--shared', '--holder', holder, '--what', 'a race'], {
      env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

test('TC-resource-queue-05 two processes that join at the same moment both hold a place, 20 times, with no EPERM and no lock or temp file left', async () => {
  for (let round = 1; round <= ROUNDS; round += 1) {
    const dir = queueFolder();
    const startAt = Date.now() + START_DELAY_MS;
    const results = await Promise.all([joinAt(dir, startAt, 'first'), joinAt(dir, startAt, 'second')]);

    for (const { status, stderr } of results) {
      assert.equal(status, 0, `round ${round}: ${stderr}`);
      assert.doesNotMatch(stderr, /EPERM|EBUSY|EACCES/);
    }
    const places = readState(dir);
    assert.deepEqual(places.map((place) => place.holder).sort(), ['first', 'second'], `round ${round}`);
    assert.equal(new Set(places.map((place) => place.key)).size, 2);
    assert.deepEqual(places.map((place) => place.state), ['holding', 'holding']);
    const joined = readHistory(dir).filter((line) => line.event === 'joined');
    assert.deepEqual(joined.map((line) => line.holder).sort(), ['first', 'second'], `round ${round}`);
    assert.deepEqual(readdirSync(dir).sort(), ['resources-history.jsonl', 'resources-in-use.json'], `round ${round}`);
  }
});
