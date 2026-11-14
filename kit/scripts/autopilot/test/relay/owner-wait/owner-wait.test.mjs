import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { closing, relayHarness, until } from '../support.mjs';

let harness;
const entries = [];

afterEach(async () => {
  await harness.service.close();
});

const options = () => ({
  log: (entry) => {
    entries.push(entry);
    harness.order.push(entry.session ? `${entry.event} ${entry.session}` : entry.event);
  },
});

async function wakeThenStop() {
  await until(() => harness.counter.polls === 1, 'long poll 1');
  assert.equal(harness.calls().length, 1);
  harness.service.addEvent('note');
  await until(() => harness.counter.polls === 2, 'long poll 2');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
}

const waitingEntries = () => entries.filter((entry) => entry.event === 'waiting');

test('TC-relay-limit-wake-03 a stopped session with no cause logs why and the closing line, polls the owner and starts no session until an event arrives', async () => {
  entries.length = 0;
  const stopped = { status: 'stopped', handedOver: 0, agentsRunning: 0 };
  harness = await relayHarness({ sessions: [{ closing: stopped }, { closing: closing('nothing_left', 0) }] });

  const finished = harness.start(options());
  await wakeThenStop();
  assert.equal(await finished, 0);

  assert.deepEqual(waitingEntries()[0], { event: 'waiting', reason: 'stopped_without_cause', closing: stopped });
  assert.equal(harness.calls().length, 2);
  assert.equal(entries.some((entry) => entry.event === 'limit_wait'), false);
});

test('TC-relay-limit-wake-04 a nothing_left session logs a plain waiting, polls the owner and starts no session until an event arrives', async () => {
  entries.length = 0;
  harness = await relayHarness({ sessions: [{ closing: closing('nothing_left', 1) }, { closing: closing('nothing_left', 0) }] });

  const finished = harness.start(options());
  await wakeThenStop();
  assert.equal(await finished, 0);

  assert.deepEqual(waitingEntries()[0], { event: 'waiting' });
  assert.equal(harness.calls().length, 2);
});
