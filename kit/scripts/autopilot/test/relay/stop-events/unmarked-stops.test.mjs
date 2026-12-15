import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { MARKER_FILE } from '../../../relay/stop/marker.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { closing, relayHarness } from '../support.mjs';

const FAILING_ANALYZER = [process.execPath, '-e', 'process.exit(3)'];
const NOT_CLEARED = /^session \S+ was not cleared: the analyzer exited with code 3/;

let harness;

afterEach(async () => {
  await harness.service.close();
});

const events = () => {
  const path = join(harness.runs, 'run-2026-10-18-1100.events.jsonl');
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};

const stops = () => events().filter(({ event }) => event === 'run_stopped');
const warnings = (t) => t.mock.method(console, 'warn', () => {});
const closeJournal = () => writeFileSync(harness.journal, readFileSync(harness.journal, 'utf8').replace(/^[^\n]*/, 'Status: finished'));
const markerWritten = () => existsSync(join(harness.stateDir, MARKER_FILE));
const unmarked = () => harness.service.state.notices.filter(({ text }) => /analyzer exited with code 3/.test(text));

async function notClearedRun(options = {}) {
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  return harness.start({ analyzer: FAILING_ANALYZER, ...options });
}

test('TC-event-log-notices-07 a session that was not cleared logs one run_stopped with its reason and leaves no stop mark', async () => {
  assert.equal(await notClearedRun(), 0);

  const [{ ts, ...event }, ...rest] = stops();
  assert.deepEqual(rest, []);
  assert.equal(typeof ts, 'string');
  assert.equal(event.event, 'run_stopped');
  assert.match(event.reason, NOT_CLEARED);
  assert.equal(markerWritten(), false);
  assert.equal(harness.order.filter((entry) => entry.startsWith('not_cleared ')).length, 1);
  assert.equal(unmarked().length, 1);
});

test('TC-event-log-notices-07 with no journal open the stop and the notice go on and the failure is one warning', async (t) => {
  warnings(t);
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });

  assert.equal(await harness.start({ analyzer: FAILING_ANALYZER, log: (entry) => { if (entry.event === 'not_cleared') closeJournal(); } }), 0);

  assert.deepEqual(events(), []);
  assert.equal(unmarked().length, 1);
  assert.deepEqual(console.warn.mock.calls.map((call) => /run_stopped event was not written: no run journal is open/.test(call.arguments[0])), [true]);
});

test('TC-event-log-notices-07 when the event log cannot be written the stop and the notice go on and the failure is one warning', async (t) => {
  warnings(t);
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
    return original(path, ...rest);
  });

  assert.equal(await harness.start({ analyzer: FAILING_ANALYZER }), 0);

  assert.equal(unmarked().length, 1);
  assert.deepEqual(console.warn.mock.calls.map((call) => /run_stopped event was not written: EBUSY/.test(call.arguments[0])), [true]);
});

test('TC-event-log-notices-08 SIGHUP with no session running and no cut session logs one run_stopped and the relay ends as before', async () => {
  const signals = new EventEmitter();
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });

  const finished = harness.start({ signals });
  await harness.pollOrEnd(finished);
  signals.emit('SIGHUP');

  assert.equal(await finished, 0);
  const [{ ts, ...event }, ...rest] = stops();
  assert.deepEqual(rest, []);
  assert.equal(typeof ts, 'string');
  assert.deepEqual(event, { event: 'run_stopped', reason: "the relay's terminal sent SIGHUP" });
  assert.equal(markerWritten(), false);
});

test('TC-event-log-notices-08 SIGINT with no session running still leaves its mark and logs no run_stopped', async () => {
  const signals = new EventEmitter();
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 0) }] });

  const finished = harness.start({ signals });
  await harness.pollOrEnd(finished);
  signals.emit('SIGINT');

  assert.equal(await finished, 0);
  assert.deepEqual(stops(), []);
  assert.equal(markerWritten(), true);
});
