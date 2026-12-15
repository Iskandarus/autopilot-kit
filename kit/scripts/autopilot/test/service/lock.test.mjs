import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT, CHAT_LOCK_MINUTES, RELAY, lockHeld, readLock, releaseLock, renewChatLock, takeLock } from '../../service/lock.mjs';
import { requestStop } from '../../service/state.mjs';
import { steps, withStop } from '../../skill.mjs';
import { processRow, processTable } from '../lock/process-table.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const MINUTE = 60 * 1000;

const bornBeforeTheLock = () => processTable([processRow(process.pid, new Date(Date.now() - MINUTE).toISOString())]);

test('a chat lock holds for its lifetime after it was taken or renewed, and a relay cannot take it within that time', () => {
  const { stateDir } = mainFolder();
  const taken = Date.parse('2026-10-18T10:00:00.000Z');
  assert.equal(takeLock(stateDir, CHAT, { now: taken }).ok, true);
  const later = taken + (CHAT_LOCK_MINUTES - 1) * MINUTE;

  assert.equal(takeLock(stateDir, RELAY, { now: later }).ok, false);
  renewChatLock(stateDir, later);
  assert.equal(lockHeld(readLock(stateDir), later + (CHAT_LOCK_MINUTES - 1) * MINUTE), true);
  assert.equal(lockHeld(readLock(stateDir), later + CHAT_LOCK_MINUTES * MINUTE), false);
  assert.equal(takeLock(stateDir, RELAY, { now: later + CHAT_LOCK_MINUTES * MINUTE }).ok, true);
  releaseLock(stateDir, RELAY);
  assert.equal(readLock(stateDir), null);
});

test('once a relay took over a chat lock gone stale, next and wait in the chat stop at once and act on no event of the owner', async () => {
  const service = await fakeService();
  fakeGitHub();
  const { root, stateDir } = mainFolder();
  const context = { root, stateDir, service: service.client(), processes: bornBeforeTheLock() };
  takeLock(stateDir, CHAT, { now: Date.now() - (CHAT_LOCK_MINUTES + 1) * MINUTE });
  assert.equal(takeLock(stateDir, RELAY).ok, true);
  service.addEvent('note', { data: { text: 'Hello.' } });

  const next = await steps.next(context);
  const waited = await steps.wait(context, ['1']);
  await service.close();

  assert.equal(next.stop, 'now');
  assert.match(next.reason, /^Stopped: the relay holds the autopilot lock/);
  assert.deepEqual([waited.ownerActed, waited.stop], [false, 'now']);
  assert.deepEqual(service.state.events.map(({ acked }) => acked), [false]);
  assert.equal(readLock(stateDir).holder, RELAY);
});

test('a stop mark in the state folder does not turn the stop now of a chat whose lock the relay holds into a graceful one', async () => {
  const service = await fakeService();
  fakeGitHub();
  const { root, stateDir } = mainFolder();
  const context = { root, stateDir, service: service.client(), processes: bornBeforeTheLock() };
  takeLock(stateDir, CHAT, { now: Date.now() - (CHAT_LOCK_MINUTES + 1) * MINUTE });
  takeLock(stateDir, RELAY);
  requestStop(stateDir, 'graceful');

  const stopped = withStop(context, await steps.next(context));
  await service.close();

  assert.equal(stopped.stop, 'now');
});
