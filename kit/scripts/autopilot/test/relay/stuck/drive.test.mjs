import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { POLL_MS } from '../../../relay/session/interactive.mjs';
import { idleClock } from '../idle/clock.mjs';
import { SECOND, drive } from '../interactive/fake-window.mjs';

const run = promisify(execFile);
const moduleOf = (path) => JSON.stringify(new URL(path, import.meta.url).href);

const STUCK_RELAY = `
import { drive } from ${moduleOf('../interactive/fake-window.mjs')};
import { idleClock } from ${moduleOf('../idle/clock.mjs')};
import { POLL_MS } from ${moduleOf('../../../relay/session/interactive.mjs')};
const clock = idleClock();
const poll = () => { clock.setTimer(poll, POLL_MS); };
poll();
const started = Date.now();
drive(clock, new Promise(() => {})).catch((error) => {
  console.log(JSON.stringify({ message: error.message, ms: Date.now() - started }));
  process.exitCode = 1;
});
`;

test('TC-relay-test-drive-bound-01 drive gives up on a relay that never finishes, and its process exits', { timeout: 40 * SECOND }, async () => {
  const failed = await run(process.execPath, ['--input-type=module', '-e', STUCK_RELAY], { timeout: 30 * SECOND }).then(() => null, (error) => error);

  assert.ok(failed, 'the process of a stuck relay exited 0');
  assert.equal(failed.killed, false, 'the process of a stuck relay was still running after 30 s');
  assert.equal(failed.code, 1);
  const { message, ms } = JSON.parse(failed.stdout);
  assert.match(message, /^The relay did not finish within 20 s of real time, after [1-9]\d* polls of its session clock\.$/);
  assert.ok(ms >= 20 * SECOND && ms < 25 * SECOND, `drive gave up after ${ms} ms`);
});

test('TC-relay-test-drive-bound-02 drive resolves with the value of a relay that finishes after three polls', async () => {
  const clock = idleClock();
  const running = new Promise((resolve) => {
    let polls = 0;
    const poll = () => {
      polls += 1;
      if (polls === 3) resolve('finished');
      else clock.setTimer(poll, POLL_MS);
    };
    clock.setTimer(poll, POLL_MS);
  });

  assert.equal(await drive(clock, running), 'finished');
  assert.equal(clock.now(), 3 * POLL_MS);
});
