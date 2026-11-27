import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { promptFileOf } from '../../../relay/session/prompt.mjs';
import { stoppedWith } from '../../../relay/stop/signals.mjs';
import { readMarker } from '../../../relay/stop/marker.mjs';
import { LOCK_FILE } from '../../../service/lock.mjs';
import { closing, relayHarness, until } from '../support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from './fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const SECOND = 'bbbbbbbb-2222-4222-8222-222222222222';

let harness;

afterEach(() => harness.service.close());

const working = (extra = {}) => ({ writes: [{ at: 0, entries: [typed('the prompt'), lead('Working on the batch now.', 'tool_use')] }], ...extra });

const planned = (status, handedOver, extra = {}) => ({
  writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText(status, handedOver)), turnEnd()] }],
  ...extra,
});

const stopOnOpen = () => planned('stopped', 0, { onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }) });

const lockHeld = () => existsSync(join(harness.stateDir, LOCK_FILE));

const lastNotice = () => JSON.stringify(harness.service.state.notices.at(-1) ?? null);

for (const [signal, holds] of [['SIGINT', true], ['SIGBREAK', true], ['SIGHUP', false]]) {
  test(`TC-relay-no-orphan-session-01 ${signal} while a session runs ends it once before the lock goes, leaves the cut and exits 0, and the next start recovers`, { timeout: CASE_TIMEOUT_MS }, async () => {
    const signals = new EventEmitter();
    let lockAtEnd = null;
    harness = await relayHarness({
      ids: [FIRST, SECOND],
      windows: [working({ onOpen: () => setImmediate(() => signals.emit(signal)), onEnd: () => { lockAtEnd = lockHeld(); } }), stopOnOpen()],
    });
    const { host, order, stateDir, runs, sessionClock } = harness;

    const code = await drive(sessionClock, harness.start({ signals }));

    assert.equal(code, 0);
    assert.equal(host.opened.length, 1);
    assert.equal(host.opened[0].ends, 1);
    assert.equal(lockAtEnd, true);
    assert.equal(lockHeld(), false);
    assert.ok(order.includes(`signal ${FIRST}`));
    const marker = readMarker(stateDir);
    assert.equal(marker.cut, stoppedWith(signal));
    assert.equal(marker.hold, holds ? undefined : false);
    assert.match(lastNotice(), new RegExp(`\\(${signal}\\)`));

    if (holds) {
      assert.equal(await harness.start(), 0);
      assert.ok(order.includes('held'));
      assert.equal(host.opened.length, 1);
    }
    const next = await drive(sessionClock, harness.start(holds ? { resume: true } : {}));

    assert.equal(next, 0);
    assert.equal(host.opened.length, 2);
    assert.equal(host.opened[1].title, 'example-project relay 1 recover bbbbbbbb');
    assert.match(readFileSync(promptFileOf(runs, SECOND), 'utf8'), new RegExp(`The last session was cut: it was stopped with the relay \\(${signal}\\)\\.`));
  });
}

for (const [signal, holds] of [['SIGINT', true], ['SIGHUP', false]]) {
  test(`TC-relay-no-orphan-session-01 ${signal} while the relay waits for the owner ends no session, leaves no cut and exits 0`, { timeout: CASE_TIMEOUT_MS }, async () => {
    const signals = new EventEmitter();
    harness = await relayHarness({ ids: [FIRST], windows: [planned('nothing_left', 0)] });
    const { host, order, stateDir, sessionClock } = harness;

    const finished = drive(sessionClock, harness.start({ signals }));
    await until(() => harness.counter.polls === 1, 'the wait for the owner');
    signals.emit(signal);

    assert.equal(await finished, 0);
    assert.equal(host.opened.length, 1);
    assert.equal(host.opened[0].ends, 1);
    assert.ok(order.includes('signal'));
    assert.equal(lockHeld(), false);
    if (holds) assert.deepEqual({ cut: readMarker(stateDir).cut, hold: readMarker(stateDir).hold }, { cut: null, hold: undefined });
    else assert.equal(readMarker(stateDir), null);
  });
}

test('TC-relay-no-orphan-session-01 Ctrl+C while a headless session runs ends its claude and leaves the cut', { timeout: CASE_TIMEOUT_MS }, async () => {
  const signals = new EventEmitter();
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1), delayMs: 60000 }] });

  const finished = harness.start({ signals });
  await until(() => harness.calls().length === 1, 'the headless session');
  signals.emit('SIGINT');

  assert.equal(await finished, 0);
  assert.equal(readMarker(harness.stateDir).cut, stoppedWith('SIGINT'));
  assert.equal(lockHeld(), false);
  const { pid } = harness.calls()[0];
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'the end of the headless claude');
});
