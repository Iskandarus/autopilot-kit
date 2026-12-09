import { CHECKOUT_COMMAND, TEMP, checkoutSource, installed, machine } from '../support.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readHistory, readState } from '../../support.mjs';

const START_AT = fileURLToPath(new URL('./start-at.mjs', import.meta.url));
const PROBE = fileURLToPath(new URL('./probe.mjs', import.meta.url));
const ROUNDS = 20;
const START_DELAY_MS = 800;

const source = checkoutSource();
const place = machine();
installed(place, source);

function writer(command, dir, startAt, holder, round, out) {
  const argv = [START_AT, String(startAt), command, 'run', 'cpu', '--exclusive', '--holder', holder, '--what', `round ${round}`, '--minutes', '1', '--', process.execPath, PROBE, out];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, argv, { env: { ...process.env, AUTOPILOT_RESOURCES_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stdout.resume();
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ holder, status, stderr }));
  });
}

test('TC-machine-resources-command-05 two writers started together, one through the placed copy and one through the kit, never hold cpu together and lose no place, 20 times', async () => {
  for (let round = 1; round <= ROUNDS; round += 1) {
    const dir = mkdtempSync(join(TEMP, 'machine-round-'));
    const probes = mkdtempSync(join(TEMP, 'probes-'));
    const startAt = Date.now() + START_DELAY_MS;
    const results = await Promise.all([
      writer(place.entry, dir, startAt, 'w1', round, join(probes, 'w1.json')),
      writer(CHECKOUT_COMMAND, dir, startAt, 'w2', round, join(probes, 'w2.json')),
    ]);
    for (const { holder, status, stderr } of results) {
      assert.equal(status, 0, `round ${round} ${holder}: ${stderr}`);
      assert.doesNotMatch(stderr, /EPERM|EBUSY|EACCES/);
      const seen = JSON.parse(readFileSync(join(probes, `${holder}.json`), 'utf8'));
      assert.deepEqual(seen.map((entry) => entry.holder), [holder], `round ${round} ${holder}`);
    }
    const history = readHistory(dir);
    const keys = [...new Set(history.map((line) => line.key))];
    assert.equal(keys.length, 2, `round ${round}`);
    for (const key of keys) {
      const lines = history.filter((line) => line.key === key);
      assert.deepEqual(lines.map((line) => line.event), ['joined', 'admitted', 'ended'], `round ${round}`);
      assert.equal(lines.at(-1).outcome, 'done');
    }
    assert.deepEqual(history.filter((line) => line.event === 'joined').map((line) => line.holder).sort(), ['w1', 'w2']);
    assert.deepEqual(readState(dir), []);
    assert.deepEqual(readdirSync(dir).sort(), ['resources-history.jsonl', 'resources-in-use.json'], `round ${round}`);
  }
});
