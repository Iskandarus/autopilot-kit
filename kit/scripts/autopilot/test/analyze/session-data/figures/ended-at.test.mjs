import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { SESSION_SCHEMA, fakeService } from '../../../support/fake-service.mjs';
import { copyRun } from '../../support.mjs';
import { at, ready, sessionRun, start } from '../../sessions/support.mjs';
import { SESSION } from '../support.mjs';
import { schemaFaults } from '../schema/check.mjs';
import { period, r2, sent } from './support.mjs';

const LIVE_PROPERTIES = ['schema_version', 'session_id', 'project', 'started_at', 'ended_at', 'end_reason', 'handed', 'merged', 'begun', 'rise_5h', 'rise_7d', 'tasks', 'roles', 'models', 'tokens', 'cost', 'run_share', 'lead_model', 'lead_share', 'lead_share_5h', 'lead_share_7d', 'lead_context', 'journal_requests', 'rounds', 'rejected', 'came_back', 'questions', 'agents', 'limit_samples', 'events', 'run'];
const LIVE_REQUIRED = ['schema_version', 'session_id', 'project', 'started_at', 'handed', 'merged', 'begun', 'tasks', 'run'];

let service;

afterEach(() => service.close());

test('TC-session-end-figures-01 the basic run is sent with the end of its last event, and a period read finds it on that day only', async () => {
  service = await fakeService();

  const { body } = await sent(service, copyRun('basic'), SESSION);

  assert.equal(body.ended_at, '2026-10-16T15:30:00.000Z');
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
  assert.deepEqual(Object.keys(SESSION_SCHEMA.properties), LIVE_PROPERTIES);
  assert.deepEqual(SESSION_SCHEMA.required, LIVE_REQUIRED);
  const onTheDay = await period(service, '--from', '2026-10-16', '--to', '2026-10-16');
  assert.equal(onTheDay.ok, true);
  assert.deepEqual(onTheDay.sessions.map((session) => session.session_id), [SESSION]);
  assert.equal((await period(service, '--from', '2026-10-17')).error, 'The service holds no session that ended on or after 2026-10-17.');
  assert.equal((await period(service, '--to', '2026-10-15')).error, 'The service holds no session that ended on or before 2026-10-15.');
});

test('TC-session-end-figures-02 the end of a session is the latest timestamp of its own span, whatever its neighbour holds', async () => {
  service = await fakeService();
  const run = r2();

  assert.equal((await sent(service, run, 'S1')).body.ended_at, '2026-10-20T09:50:03.000Z');
  assert.equal((await sent(service, run, 'S2')).body.ended_at, '2026-10-20T10:40:03.000Z');
});

test('TC-session-end-figures-02 an earlier event written last in the file does not move the end', async () => {
  service = await fakeService();
  const basic = copyRun('basic');
  appendFileSync(basic.journal.replace(/\.md$/, '.events.jsonl'), '{"ts":"2026-10-16T14:09:00.000Z","event":"round","issue":7402}\n');

  assert.equal((await sent(service, basic, SESSION)).body.ended_at, '2026-10-16T15:30:00.000Z');
});

test('TC-session-end-figures-02 a session that ends after midnight is read on the day it ended and not on the day it started', async () => {
  service = await fakeService();
  const events = [{ ts: '2026-10-16T23:50:00.000Z', event: 'session_start', session: 'M' }, { ts: '2026-10-17T00:20:01.000Z', event: 'ready', issue: 7 }];

  const { body } = await sent(service, sessionRun({ events }), 'M');

  assert.equal(body.ended_at, '2026-10-17T00:20:01.000Z');
  assert.deepEqual((await period(service, '--from', '2026-10-17', '--to', '2026-10-17')).sessions.map((session) => session.session_id), ['M']);
  assert.equal((await period(service, '--from', '2026-10-16', '--to', '2026-10-16')).error, 'The service holds no session that ended from 2026-10-16 to 2026-10-16.');
});

test('TC-session-end-figures-03 a session with no span ends at the latest of its own event lines', async () => {
  service = await fakeService();
  const events = [{ ...ready(8, 30), session: 'S3' }, { ...ready(7, 40), session: 'S3' }];

  assert.equal((await sent(service, sessionRun({ events }), 'S3')).body.ended_at, '2026-10-20T09:40:01.000Z');
});

test('TC-session-end-figures-03 a session with only a transcript ends at the latest line of the transcript', async () => {
  service = await fakeService();
  const run = sessionRun({ events: [start('S1', 0)] });
  const lines = [35, 45].map((minute) => JSON.stringify({ type: 'user', timestamp: at(minute), message: { content: 'Run.' } }));
  writeFileSync(join(run.projects, 'S3.jsonl'), `${lines.join('\n')}\n`);

  assert.equal((await sent(service, run, 'S3')).body.ended_at, '2026-10-20T09:45:00.000Z');
});

test('TC-session-end-figures-03 a session with no line at all is sent with no end, and no period read finds it', async () => {
  service = await fakeService();

  const { printed, body } = await sent(service, sessionRun({ events: [start('S1', 0)] }), 'S3', ['--started-at', '2026-10-18T11:00:00.000Z']);

  assert.equal(printed.ok, true);
  assert.equal(body.ended_at ?? null, null);
  assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);
  assert.equal((await period(service, '--from', '2026-10-18', '--to', '2026-10-18')).error, 'The service holds no session that ended from 2026-10-18 to 2026-10-18.');
});
