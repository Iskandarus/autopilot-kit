import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replacePause } from '../../shell.mjs';
import { closeService, f20, runNext } from '../steps/next-read/fixture.mjs';

const EVENTS = { notes: [], merged: [], notMerged: [], answered: [], skipped: [], failed: [] };
const READ = 'gh api repos/{owner}/{repo}/issues/8021';
const errorJson = (message, status) => JSON.stringify({ message, documentation_url: 'https://docs.github.com/rest/issues/issues#get-an-issue', status: String(status) });

const EXAMPLES = [
  ['404', { stdout: errorJson('Not Found', 404), stderr: 'gh: Not Found (HTTP 404)' }],
  ['410', { stdout: errorJson('This issue was deleted', 410), stderr: 'gh: This issue was deleted (HTTP 410)' }],
  ['403 that is not a burst', { stdout: errorJson('Resource not accessible by personal access token', 403), stderr: 'gh: Resource not accessible by personal access token (HTTP 403)' }],
];

afterEach(async () => {
  replacePause(null);
  await closeService();
});

for (const [name, failure] of EXAMPLES) {
  test(`TC-rest-issue-calls-03 a REST read of a lone row issue failing with ${name} refuses next once with GitHub's line and drops no row`, async () => {
    const fixture = f20();
    fixture.rows.push({ issue: 8021, title: 'Task 8021', status: 'todo' });
    fixture.issues[8021] = { state: 'OPEN', labels: [], missing: true };
    const pauses = [];
    replacePause((ms) => pauses.push(ms));

    const { result, calls, rowsSent } = await runNext({ ...fixture, restFailures: { [READ]: [failure] } });

    assert.deepEqual(result, { ...EVENTS, ok: false, reason: `The issues of the roadmap rows are not readable: ${failure.stderr}` });
    assert.equal(calls.filter((line) => line === READ).length, 1);
    assert.deepEqual(pauses, []);
    assert.deepEqual(rowsSent.filter((line) => line.startsWith('row 8021')), []);
  });
}
