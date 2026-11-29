import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../support/fake-service.mjs';
import { files, project, readStatistics } from './support.mjs';

const S1 = { session_id: 's-1', ended_at: '2026-11-28T10:00:00Z', handed: 2, merged: 1, begun: 3, tasks: { 7401: { rounds: 1 } }, run: { id: '2026-11-27', handed: 2 } };
const S2 = { session_id: 's-2', ended_at: '2026-11-29T08:30:00Z', handed: 1, merged: 1, begun: 1, tasks: {}, run: { id: '2026-11-28', handed: 1 } };

let service;

afterEach(() => service.close());

test('TC-analyze-from-service-01 a period read passes from and to as given and prints the sessions in the service order with their totals', async () => {
  service = await fakeService({ sessionsAnswer: { sessions: [S1, S2] } });
  const where = project();
  const before = files(where.cwd);

  const { lines, printed } = await readStatistics(where, ['--from', '2026-11-28', '--to', '2026-11-29'], service);

  assert.deepEqual(service.state.urls, ['GET /api/sessions?from=2026-11-28&to=2026-11-29']);
  assert.deepEqual(service.state.authorizations, ['Bearer test-token']);
  assert.equal(lines.length, 1);
  assert.deepEqual(printed, {
    ok: true,
    read: { from: '2026-11-28', to: '2026-11-29' },
    sessions: [S1, S2],
    totals: { sessions: 2, handed: 3, merged: 2, begun: 4 },
    partial: [],
  });
  assert.deepEqual(files(where.cwd), before);
});

test('TC-analyze-from-service-01 a period with only its start sends only from', async () => {
  service = await fakeService({ sessionsAnswer: { sessions: [S2] } });

  const { printed } = await readStatistics(project(), ['--from', '2026-11-28'], service);

  assert.deepEqual(service.state.urls, ['GET /api/sessions?from=2026-11-28']);
  assert.deepEqual(printed.read, { from: '2026-11-28' });
  assert.deepEqual(printed.sessions, [S2]);
});

test('TC-analyze-from-service-03 an imported session with null counts adds nothing to the totals, is listed as partial and stays as kept', async () => {
  const P = { session_id: 'imp-1', ended_at: '2026-11-28T07:00:00Z', handed: null, merged: null, begun: null, tasks: null, run: null };
  const Q = { session_id: 's-q', ended_at: '2026-11-28T12:00:00Z', handed: 1, merged: 0, begun: 2, tasks: {}, run: { id: '2026-11-28' } };
  service = await fakeService({ sessionsAnswer: { sessions: [P, Q] } });

  const { printed } = await readStatistics(project(), ['--from', '2026-11-28', '--to', '2026-11-28'], service);

  assert.equal(printed.ok, true);
  assert.deepEqual(printed.totals, { sessions: 2, handed: 1, merged: 0, begun: 2 });
  assert.deepEqual(printed.partial, ['imp-1']);
  assert.deepEqual(printed.sessions, [P, Q]);
});
