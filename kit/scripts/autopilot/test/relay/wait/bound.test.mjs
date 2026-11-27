import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { promptFileOf } from '../../../relay/session/prompt.mjs';
import { writeMark } from '../limit-resume/support.mjs';
import { drive, lead, typed } from '../interactive/fake-window.mjs';
import { closing, relayHarness } from '../support.mjs';
import { until } from './wait.mjs';

const BOUND_MS = 1000;
const INSIDE_BOUND_MS = 10 * BOUND_MS;
const ID = 'ffffffff-6666-4666-8666-666666666666';

let harness = null;

afterEach(async () => {
  await harness?.service.close();
  harness = null;
});

test('TC-relay-tests-under-load-03 the recover harness with the prompt file removed fails inside the bound and names the event', { timeout: INSIDE_BOUND_MS }, async () => {
  harness = await relayHarness({ ids: ['S1'] });
  harness.plan([{ closing: closing('nothing_left', 0) }]);
  harness.start({ batch: 1 });

  await assert.rejects(until(() => existsSync(promptFileOf(harness.runs, 'S1')), 'the prompt file', { bound: BOUND_MS }), { message: 'Timed out waiting for the prompt file.' });
});

test('TC-relay-tests-under-load-03 the prompt harness with no prompt file written and no request at the service fails inside the bound and names the event', { timeout: INSIDE_BOUND_MS }, async () => {
  harness = await relayHarness({ ids: [ID], windows: [{ writes: [{ at: 0, entries: [typed('recover'), lead('Working.', 'tool_use')] }] }] });
  writeMark(harness.stateDir, { cut: 'it exited with code 1 and no closing line' });
  const running = harness.start({ resume: true });

  await assert.rejects(drive(harness.sessionClock, running, { bound: BOUND_MS }), /^Error: The relay did not finish within 1 s of real time, after [1-9]\d* polls of its session clock\.$/);
  await assert.rejects(until(() => harness.service.state.requests.some((request) => request.path === '/api/never'), 'the request at the service', { bound: BOUND_MS }), { message: 'Timed out waiting for the request at the service.' });
});
