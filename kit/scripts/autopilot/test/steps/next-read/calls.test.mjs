import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SPENT } from '../../support/rate-limit.mjs';
import { aliasedIssues, closeService, f20, runNext } from './fixture.mjs';

const BLOCKERS_READ = (numbers) => numbers.map((issue) => `gh api repos/{owner}/{repo}/issues/${issue}/dependencies/blocked_by`);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const REFUSAL = 'GraphQL: API rate limit already exceeded for user ID 1';
const COPIES_WARNING = "The project board is not readable, so the roadmap rows' copies of the statuses are used: ";
const marked = (issue) => ({ issue, title: `Task ${issue}`, status: 'Todo', overlaps: [], blockedBy: [] });

afterEach(() => closeService());

test('TC-batched-next-read-02 next over 20 rows makes 7 gh calls: one batched query for every issue and the 6 blocker reads', async () => {
  const { calls, requests } = await runNext(f20());

  assert.equal(calls.length, 7);
  assert.deepEqual(calls, ['gh api graphql --input -', ...BLOCKERS_READ([8009, 8001, 8002, 8003, 8004, 8005])]);
  assert.deepEqual(requests.map(aliasedIssues), [range(8001, 8020)]);
  assert.equal(calls.some((line) => line.startsWith('gh project item-list') || /^gh api repos\/\{owner\}\/\{repo\}\/issues\/\d+$/.test(line)), false);
});

test('TC-batched-next-read-03 a roadmap of 51 rows is read in two batches of 50 and 1, and its last row is seen', async () => {
  const numbers = range(8201, 8251);
  const board = Object.fromEntries(numbers.map((issue) => [issue, issue === 8251 ? 'Todo' : 'Done']));
  const rows = numbers.map((issue) => ({ issue, title: `Task ${issue}`, status: 'todo' }));

  const { result, calls, requests } = await runNext({ rows, board });

  assert.deepEqual(requests.map((query) => aliasedIssues(query).length), [50, 1]);
  assert.deepEqual(requests.map(aliasedIssues), [range(8201, 8250), [8251]]);
  assert.deepEqual(result.todo.map((row) => row.issue), [8251]);
  assert.deepEqual(calls, ['gh api graphql --input -', 'gh api graphql --input -', ...BLOCKERS_READ([8251])]);
});

const COPIES_LISTS = {
  reopened: [marked(8009)],
  todo: [8001, 8002, 8003, 8004, 8005].map(marked),
  backlog: [],
  blocked: [],
  noCard: [],
  inFlight: [{ issue: 8012, title: 'Task 8012', status: 'In test' }],
  waiting: [],
  removed: [{ issue: 8018, title: 'Task 8018' }, { issue: 8019, title: 'Task 8019' }],
  places: { atOnce: 3, source: 'configuration', held: 1, free: 2 },
};

test('TC-batched-next-read-05 a refused batch with the issues readable goes by the rows\' copies with the board warning and sends no row status', async () => {
  const { result, rowsSent } = await runNext({ ...f20(), rowsReadRefusal: REFUSAL });

  const { warning, notes, merged, notMerged, answered, skipped, failed, ...lists } = result;
  assert.ok(warning.startsWith(COPIES_WARNING), warning);
  assert.ok(warning.includes(REFUSAL), warning);
  assert.deepEqual(lists, COPIES_LISTS);
  assert.deepEqual(rowsSent, ['row 8018 removed', 'row 8019 removed']);
});

test('TC-batched-next-read-05 a refused batch with the issues refused too answers ok false with the old reason', async () => {
  const { result } = await runNext({ ...f20(), rowsReadRefusal: REFUSAL, failing: ['gh api repos/{owner}/{repo}/issues/'] });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'The issues of the roadmap rows are not readable: refused by the test: gh api repos/{owner}/{repo}/issues/8001');
});

test('TC-batched-next-read-05 a refused batch with the GraphQL limit spent names the reset in the warning', async () => {
  const { result } = await runNext({ ...f20(), rowsReadRefusal: REFUSAL, rateLimit: SPENT });

  assert.ok(result.warning.startsWith(COPIES_WARNING), result.warning);
  assert.match(result.warning, /GraphQL limit is spent, it resets at 2026-11-13 21:00 \(2026-11-13T21:00:00\.000Z\), in -?\d+ minutes\.$/);
});
