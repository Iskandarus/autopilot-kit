import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { ServiceError } from '../../service/api.mjs';
import { openState } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { fakeClock } from '../support/clock/fake-clock.mjs';
import { heldEvents } from '../support/clock/held-events.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const SLICE_MS = 30;
const WINDOW_MINUTES = '1';
const NEVER_ANSWERED_WAITS = [50, 50, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5];

let folder;

beforeEach(() => {
  fakeGitHub();
  folder = mainFolder();
  mkdirSync(folder.stateDir, { recursive: true });
});

function onFakeClock(answer) {
  const clock = fakeClock();
  const service = heldEvents(clock, answer);
  return { clock, service, context: { ...folder, service, clock } };
}

const timeouts = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;

test('TC-fake-clock-owner-wait-01 TC-token-economy-05 under a graceful stop wait still returns when the owner acts', async () => {
  writeFileSync(join(folder.stateDir, 'STOP'), 'now');
  const state = openState(folder.stateDir);
  state.data.lastSeen = 41;
  state.save();
  const { clock, service, context } = onFakeClock((poll) => (poll === 3 ? [{ id: 42, kind: 'note' }] : undefined));

  const result = await steps.wait(context, [WINDOW_MINUTES]);

  assert.deepEqual(result, { ownerActed: true });
  assert.equal(service.polls.length, 3);
  assert.equal(clock.now(), 10000);
  assert.deepEqual(service.polls.map(({ after, limit }) => ({ after, limit })), Array(3).fill({ after: 41, limit: 1 }));
  assert.deepEqual(service.acks, []);
});

for (const [example, stop] of [['no stop file', null], ['a graceful stop', 'STOP']]) {
  test(`TC-fake-clock-owner-wait-02 TC-token-economy-05 with ${example} wait with no event lasts the whole window`, async () => {
    if (stop) writeFileSync(join(folder.stateDir, stop), 'now');
    const { clock, service, context } = onFakeClock();

    const result = await steps.wait(context, [WINDOW_MINUTES]);

    assert.deepEqual(result, { ownerActed: false });
    assert.deepEqual(service.polls.map(({ wait }) => wait), NEVER_ANSWERED_WAITS);
    assert.equal(clock.now(), 60000);
  });
}

test('TC-fake-clock-owner-wait-03 TC-token-economy-05 under stop now wait returns at once whatever the service holds', async () => {
  writeFileSync(join(folder.stateDir, 'STOP_NOW'), 'now');
  const { clock, service, context } = onFakeClock(() => [{ id: 1, kind: 'note' }]);

  const result = await steps.wait(context, [WINDOW_MINUTES]);

  assert.deepEqual(result, { ownerActed: false });
  assert.equal(service.polls.length, 0);
  assert.equal(clock.now(), 0);
});

test('TC-fake-clock-owner-wait-04 wait pauses on the clock before it polls again a service that does not answer', { timeout: 60000 }, async () => {
  const { clock, service, context } = onFakeClock(() => {
    throw new ServiceError('The service at http://stub does not answer: ECONNREFUSED', 0);
  });

  const result = await steps.wait(context, [WINDOW_MINUTES]);

  assert.deepEqual(result, { ownerActed: false });
  assert.equal(service.polls.length, 12);
  assert.deepEqual(service.polls.map(({ at }) => at), Array.from({ length: 12 }, (_, index) => index * 5000));
  assert.deepEqual(clock.sleeps, Array(12).fill(5000));
  assert.equal(clock.now(), 60000);
});

test('TC-fake-clock-owner-wait-06 wait on the real clock leaves no cut or retry timer behind', async () => {
  const service = heldEvents({ now: Date.now }, () => [{ id: 1, kind: 'note' }]);
  const before = timeouts();

  const result = await steps.wait({ ...folder, service }, [WINDOW_MINUTES]);

  assert.deepEqual(result, { ownerActed: true });
  assert.equal(service.polls.length, 1);
  assert.ok(timeouts() <= before, `${timeouts()} timeouts after the wait, ${before} before`);
});

for (const [window, lastSlice] of [[120, 30], [100, 10]]) {
  test(`TC-sliced-wait-load-01 with a window of ${window} ms at most one events request is open and none is left when a slice ends`, async () => {
    const { clock, service, context } = onFakeClock();

    const result = await steps.wait({ ...context, stopCheckMs: SLICE_MS }, [String(window / 60000)]);

    assert.deepEqual(result, { ownerActed: false });
    assert.deepEqual(service.polls.map(({ at }) => at), [0, 30, 60, 90]);
    assert.deepEqual(clock.sleeps.slice(-1), [lastSlice]);
    assert.equal(service.openMax, 1);
    assert.equal(service.open, 0);
    assert.equal(clock.now(), window);
  });
}

test('TC-sliced-wait-load-02 when every events request fails at most one is open and the wait pauses a slice after each', async () => {
  const { clock, service, context } = onFakeClock(() => {
    throw new ServiceError('The service at http://stub does not answer: ECONNREFUSED', 0);
  });

  const result = await steps.wait({ ...context, stopCheckMs: SLICE_MS }, [String(120 / 60000)]);

  assert.deepEqual(result, { ownerActed: false });
  assert.deepEqual(service.polls.map(({ at }) => at), [0, 30, 60, 90]);
  assert.deepEqual(clock.sleeps, [30, 30, 30, 30]);
  assert.equal(service.openMax, 1);
  assert.equal(service.open, 0);
});
