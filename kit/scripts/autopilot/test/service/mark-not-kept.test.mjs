import { HOME, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { saveLimits } from '../../parallel/limits.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { limitsWarning, maskResets } from '../support/notices.mjs';
import { LOCK_HELD, heldLock, undroppedLock } from './state/held-lock.mjs';

const ISSUE = 7012;

let service;
let context;
let lock;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' } });
  const folder = mainFolder();
  lock = heldLock(folder);
  context = { ...folder, service: service.client(), stateLock: lock.clock };
});

afterEach(async () => {
  rmSync(join(HOME, '.claude', 'autopilot-limits.json'), { force: true });
  await service.close();
});

const acksOf = ({ id }) => service.state.requests.filter((request) => request === `POST /api/events/${id}/ack`).length;

test("TC-mark-not-kept-03 next keeps the owner's note while the lock of the state is held, and acknowledges it once", async () => {
  const event = service.addEvent('note', { data: { text: 'Use the second name.' } });
  lock.hold();

  const result = await steps.next(context);

  assert.deepEqual(result.notes, [{ at: event.at, issue: null, text: 'Use the second name.' }]);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.waiting.map(({ issue }) => issue), [ISSUE]);

  lock.release();
  const again = await steps.next(context);

  assert.deepEqual(again.notes, []);
  assert.equal('stateNotKept' in again, false);
  assert.equal(acksOf(event), 1);
});

test('next keeps its report when only the limits warning cannot be kept, and warns the owner once it can', async () => {
  saveLimits({ five_hour: { used_percentage: 88, resets_at: Math.floor(Date.now() / 1000) + 3600 } });
  const event = service.addEvent('note', { data: { text: 'Use the second name.' } });
  const client = context.service;
  const locking = { ...client, reportLimits: (report) => client.reportLimits(report).finally(lock.hold) };

  const result = await steps.next({ ...context, service: locking });

  assert.deepEqual(result.notes.map(({ text }) => text), ['Use the second name.']);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.deepEqual(service.state.notices, []);

  lock.release();
  const again = await steps.next(context);

  assert.equal('stateNotKept' in again, false);
  assert.deepEqual(service.state.notices.map(({ text }) => maskResets(text)), [limitsWarning('5h', 12)]);
  assert.equal(acksOf(event), 1);
});

test('next warns the owner of low limits once though the lock of the kept warning could not be removed', async (t) => {
  saveLimits({ five_hour: { used_percentage: 88, resets_at: Math.floor(Date.now() / 1000) + 3600 } });
  const client = context.service;
  const spoiling = { ...client, reportLimits: (report) => client.reportLimits(report).finally(() => undroppedLock(t, context)) };

  const result = await steps.next({ ...context, service: spoiling });
  await steps.next(context);

  assert.equal('stateNotKept' in result, false);
  assert.deepEqual(service.state.notices.map(({ text }) => maskResets(text)), [limitsWarning('5h', 12)]);
});

test("an answer whose card marks cannot be cleared stays unacknowledged in failed, and the next next brings it", async () => {
  const event = service.addEvent('answer', { issue: ISSUE, data: { option: 1, text: 'The second name.' } });
  lock.hold();

  const held = await steps.next(context);

  assert.deepEqual(held.answered, []);
  assert.deepEqual(held.failed.map(({ id }) => id), [event.id]);
  assert.match(held.failed[0].reason, LOCK_HELD);
  assert.equal(acksOf(event), 0);

  lock.release();
  const result = await steps.next(context);

  assert.deepEqual(result.answered.map(({ answer }) => answer), ['The second name.']);
  assert.deepEqual(result.failed, []);
  assert.equal(acksOf(event), 1);
});
