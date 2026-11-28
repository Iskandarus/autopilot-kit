import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { closing, fakeClock, relayHarness, until } from '../support.mjs';

const RELAY_START = '2026-10-18T11:00:00.000Z';

let harness;

afterEach(() => harness.service.close());

test('TC-session-data-send-07 a relay session cut before it wrote anything is sent with the start the relay passed, and the relay goes on', async () => {
  harness = await relayHarness({ ids: ['S3', 'S4'], sessions: [{ exit: 137 }, { closing: closing('nothing_left', 0) }] });

  const finished = harness.start({ batch: 2, ...fakeClock(RELAY_START) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  assert.equal(harness.calls().length, 2);
  const [first, second] = harness.service.state.sessions.map(({ body }) => body);
  assert.equal(first.session_id, 'S3');
  assert.equal(first.started_at, RELAY_START);
  assert.deepEqual([first.handed, first.merged, first.begun], [0, 0, 0]);
  assert.deepEqual(first.tasks, {});
  assert.equal(second.session_id, 'S4');
  assert.ok(harness.order.indexOf('cleared S3') >= 0);
});
