import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../../support/fake-service.mjs';
import { copyRun } from '../../support.mjs';
import { SESSION, SESSION_POST, sendRun } from '../support.mjs';

const RELAY_START = '2026-10-18T11:00:00.000Z';

let service;

afterEach(() => service.close());

test('TC-session-data-send-07 a relay session that wrote nothing is sent with the start the relay passed and zero counts', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'), ['--session', 'S3', '--started-at', RELAY_START]);

  assert.equal(printed.ok, true);
  assert.equal(printed.sent, true);
  const [{ body }] = service.state.sessions;
  assert.equal(body.session_id, 'S3');
  assert.equal(body.started_at, RELAY_START);
  assert.deepEqual([body.handed, body.merged, body.begun], [0, 0, 0]);
  assert.deepEqual(body.tasks, {});
});

test('TC-session-data-send-07 the same session without --started-at answers ok false and sends nothing', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'), ['--session', 'S3']);

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, false);
  assert.equal(service.state.requests.includes(SESSION_POST), false);
});

test('TC-session-data-send-07 --started-at yesterday answers ok false and retry false, names the flag and sends nothing', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'), ['--session', 'S3', '--started-at', 'yesterday']);

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, false);
  assert.match(printed.error, /--started-at/);
  assert.equal(service.state.requests.includes(SESSION_POST), false);
});

test('TC-session-data-send-07 --started-at with no value answers ok false and names the flag', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'), ['--session', 'S3', '--started-at']);

  assert.equal(printed.ok, false);
  assert.equal(printed.retry, false);
  assert.match(printed.error, /--started-at/);
  assert.equal(service.state.requests.includes(SESSION_POST), false);
});

test('TC-session-data-send-07 a session_start comes before the start the relay passed', async () => {
  service = await fakeService();

  const printed = await sendRun(service, copyRun('basic'), ['--session', SESSION, '--started-at', RELAY_START]);

  assert.equal(printed.ok, true);
  assert.equal(service.state.sessions[0].body.started_at, '2026-10-16T14:05:00.000Z');
});

test('TC-session-data-send-07 the earliest line of the transcript comes before the start the relay passed', async () => {
  service = await fakeService();
  const run = copyRun('basic');
  writeFileSync(join(run.projects, 'S3.jsonl'), `${JSON.stringify({ type: 'user', timestamp: '2026-10-18T11:04:00.000Z', message: { content: 'Run.' } })}\n`);

  const printed = await sendRun(service, run, ['--session', 'S3', '--started-at', RELAY_START]);

  assert.equal(printed.ok, true);
  assert.equal(service.state.sessions[0].body.started_at, '2026-10-18T11:04:00.000Z');
});
