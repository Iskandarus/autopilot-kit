import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeService } from '../../support/fake-service.mjs';
import { files, project, readStatistics } from './support.mjs';

const USAGE = 'Usage: read.mjs [--run <id> | [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]]';
const OLD_RUN = { session_id: 's-old', ended_at: null, handed: 1, merged: 1, begun: 1, tasks: {}, run: { id: '2026-11-27' } };

let service;

afterEach(() => service.close());

const cases = [
  ['an empty period', ['--from', '2026-11-28', '--to', '2026-11-29'], ['run-2026-11-28-0930.md'], { sessions: [] }, 'The service holds no session that ended from 2026-11-28 to 2026-11-29.', ['GET /api/sessions?from=2026-11-28&to=2026-11-29']],
  ['a run with no session', ['--run', '2026-11-26'], ['run-2026-11-28-0930.md'], { sessions: [OLD_RUN] }, 'The service holds no session of run 2026-11-26.', ['GET /api/sessions']],
  ['no argument and no journal', [], [], { sessions: [OLD_RUN] }, USAGE, []],
];

for (const [name, args, journals, answer, error, urls] of cases) {
  test(`TC-analyze-from-service-04 ${name} prints the reason with no sessions and writes no file`, async () => {
    service = await fakeService({ sessionsAnswer: answer });
    const where = project(journals);
    const before = files(where.cwd);

    const { lines, printed } = await readStatistics(where, args, service);

    assert.equal(lines.length, 1);
    assert.deepEqual(printed, { ok: false, error });
    assert.deepEqual(service.state.urls, urls);
    assert.deepEqual(files(where.cwd), before);
  });
}
