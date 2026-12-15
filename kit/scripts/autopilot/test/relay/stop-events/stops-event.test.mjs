import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { MARKER_FILE } from '../../../relay/stop/marker.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { closing, relayHarness } from '../support.mjs';

const REASON = 'three sessions in a row handed nothing to the owner';
const sessions = () => [1, 2, 3].map(() => ({ closing: closing('nothing_left', 0) }));

let harness;

afterEach(async () => {
  await harness.service.close();
});

const wake = async (polls, text) => {
  await harness.pollOrEnd(undefined, polls);
  harness.service.addEvent('note', { data: { text } });
};

const finishJournals = () => {
  for (const name of readdirSync(harness.runs).filter((file) => file.endsWith('.md'))) {
    const path = join(harness.runs, name);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^[^\n]*/, 'Status: finished'));
  }
};

async function runToStop(options) {
  const finished = harness.start(options);
  await wake(1, 'One.');
  await wake(2, 'Two.');
  return finished;
}

const events = () => {
  const path = join(harness.runs, 'run-2026-10-18-1100.events.jsonl');
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};

const stops = () => events().filter(({ event }) => event === 'run_stopped');
const told = () => harness.service.state.notices.map(({ text }) => text);

test('TC-event-log-notices-05 a stop with no mark logs run_stopped with its reason and writes no stop mark', async () => {
  harness = await relayHarness({ sessions: sessions() });

  assert.equal(await runToStop(), 0);

  const [{ ts, ...event }, ...rest] = stops();
  assert.deepEqual(rest, []);
  assert.equal(typeof ts, 'string');
  assert.deepEqual(event, { event: 'run_stopped', reason: REASON });
  assert.equal(existsSync(join(harness.stateDir, MARKER_FILE)), false);
  assert.deepEqual(told().filter((text) => text.includes(REASON)).length, 1);
});

test('TC-event-log-notices-06 with no journal open the stop and the notice go on and the failure is a warning', async (t) => {
  t.mock.method(console, 'warn', () => {});
  harness = await relayHarness({ sessions: sessions() });

  const log = (entry) => { if (entry.event === 'stopped') finishJournals(); };

  assert.equal(await runToStop({ log }), 0);

  assert.deepEqual(events(), []);
  assert.deepEqual(told().filter((text) => text.includes(REASON)).length, 1);
  assert.deepEqual(console.warn.mock.calls.map((call) => /run_stopped event was not written: no run journal is open/.test(call.arguments[0])), [true]);
});

test('TC-event-log-notices-06 when the event log cannot be written the stop and the notice go on and the failure is a warning', async (t) => {
  t.mock.method(console, 'warn', () => {});
  harness = await relayHarness({ sessions: sessions() });
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
    return original(path, ...rest);
  });

  assert.equal(await runToStop(), 0);

  assert.deepEqual(told().filter((text) => text.includes(REASON)).length, 1);
  assert.deepEqual(console.warn.mock.calls.map((call) => /run_stopped event was not written: EBUSY/.test(call.arguments[0])), [true]);
});
