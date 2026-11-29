import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../support/fake-service.mjs';
import { files, project, readStatistics } from './support.mjs';

const session = (id, run) => ({ session_id: id, ended_at: null, handed: 1, merged: 0, begun: 1, tasks: {}, run });
const A = session('s-a', { id: '2026-11-27' });
const B = session('s-b', { id: '2026-11-28' });
const C = session('s-c', { id: '2026-11-28' });
const D = session('s-d', { id: null });
const JOURNALS = ['run-2026-11-27-0900.md', 'run-2026-11-28-0930.md'];

let service;

afterEach(() => service.close());

test('TC-analyze-from-service-02 with no argument the reader reads every session once and keeps those of the newest journal run', async () => {
  service = await fakeService({ sessionsAnswer: { sessions: [A, B, C, D] } });
  const where = project(JOURNALS);
  const before = files(where.cwd);

  const { lines, printed } = await readStatistics(where, [], service);

  assert.deepEqual(service.state.urls, ['GET /api/sessions']);
  assert.equal(lines.length, 1);
  assert.equal(printed.ok, true);
  assert.deepEqual(printed.read, { run: '2026-11-28' });
  assert.deepEqual(printed.sessions, [B, C]);
  assert.deepEqual(printed.totals, { sessions: 2, handed: 2, merged: 0, begun: 2 });
  assert.deepEqual(files(where.cwd), before);
});

test('TC-analyze-from-service-02 a named run keeps only its sessions, and a session of no run is in no run read', async () => {
  service = await fakeService({ sessionsAnswer: { sessions: [A, B, C, D] } });
  const where = project(JOURNALS);

  const named = await readStatistics(where, ['--run', '2026-11-27'], service);
  const newest = await readStatistics(where, [], service);

  assert.deepEqual(service.state.urls, ['GET /api/sessions', 'GET /api/sessions']);
  assert.deepEqual(named.printed.read, { run: '2026-11-27' });
  assert.deepEqual(named.printed.sessions, [A]);
  for (const { printed } of [named, newest]) assert.equal(printed.sessions.some((kept) => kept.session_id === D.session_id), false);
});
