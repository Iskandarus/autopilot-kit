import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { closing, relayHarness } from '../support.mjs';

const RELAY_TESTS = join(dirname(fileURLToPath(import.meta.url)), '..');
const OWN_FILE = fileURLToPath(import.meta.url);
const POLL_WAIT = /\buntil\(.*(counter\.polls|\bpolls\b)/;
const ENDED = 'The relay ended before its owner poll.';

let harness;

afterEach(async () => {
  await harness?.service.close();
  harness = null;
});

const sourcesBelow = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name);
  if (entry.isDirectory()) return sourcesBelow(path);
  return path.endsWith('.mjs') && path !== OWN_FILE ? [path] : [];
});

test('TC-relay-poll-event-01 the wait resolves on the first owner poll and a graceful stop ends the relay with 0', async () => {
  harness = await relayHarness({ sessions: [{ closing: closing('batch_done', 1) }, { closing: closing('nothing_left', 0) }] });
  const finished = harness.start({ batch: 2 });

  await harness.pollOrEnd(finished);
  assert.equal(harness.counter.polls, 1);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });

  assert.equal(await finished, 0);
});

test('TC-relay-poll-event-02 a wait for a poll count already passed resolves at once', async () => {
  harness = await relayHarness({ sessions: [] });
  const running = new Promise(() => {});

  harness.counter.polls = 2;
  await harness.polled(1);
  await harness.pollOrEnd(running, 1);

  harness.counter.polls = 3;
  await harness.polled(2);
  await harness.pollOrEnd(running, 2);
});

test('TC-relay-poll-event-03 a relay that ends or fails before the owner poll fails the wait with its own error', async () => {
  harness = await relayHarness({ sessions: [] });

  await assert.rejects(harness.pollOrEnd(Promise.resolve(0)), { message: ENDED });
  await assert.rejects(harness.pollOrEnd(Promise.reject(new Error('the relay failed on its own'))), { message: 'the relay failed on its own' });
});

test('TC-relay-poll-event-04 no relay test waits on a poll counter with until', () => {
  assert.equal(POLL_WAIT.test("await until(() => counter.polls === 1, 'poll')"), true);
  assert.equal(POLL_WAIT.test('assert.equal(counter.polls, 2)'), false);

  const offenders = sourcesBelow(RELAY_TESTS).flatMap((path) => readFileSync(path, 'utf8').split('\n').filter((line) => POLL_WAIT.test(line)).map((line) => `${path}: ${line.trim()}`));

  assert.deepEqual(offenders, []);
});
