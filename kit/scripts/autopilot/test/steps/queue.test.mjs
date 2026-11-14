import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ROWS = [
  { issue: 7101, title: 'Interrupted upload' },
  { issue: 7102, title: 'Sign-in' },
  { issue: 7103, title: 'Release APK' },
  { issue: 7104, title: 'Someday' },
  { issue: 7105, title: 'Merged on GitHub' },
  { issue: 7106, title: 'Sent back' },
  { issue: 7107, title: 'Asked the owner' },
  { issue: 7108, title: 'Next in line' },
  { issue: 7109, title: 'Not on the board' },
];
const BOARD = {
  7101: 'In test',
  7102: 'Todo',
  7103: 'Blocked',
  7104: 'Backlog',
  7105: 'Done',
  7106: 'Todo',
  7107: 'Waiting for owner',
  7108: 'Todo',
};
const ISSUES = {
  7105: { state: 'CLOSED', labels: [] },
  7106: { state: 'OPEN', labels: ['reopened'] },
};

let service;

async function run(options = {}) {
  const journal = [];
  service = await fakeService({ journal, rows: options.rows ?? ROWS });
  fakeGitHub({ journal, board: BOARD, issues: structuredClone(ISSUES), failing: options.failing ?? [] });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { result: await steps.next(context), journal };
}

const issues = (list) => list.map((row) => row.issue);

afterEach(() => service.close());

test('the queue takes the service rows in the order of their positions and sorts them by the board', async () => {
  const { result } = await run();

  assert.deepEqual(issues(result.reopened), [7106]);
  assert.deepEqual(issues(result.todo), [7102, 7108]);
  assert.deepEqual(issues(result.noCard), [7109]);
  assert.deepEqual(issues(result.blocked), [7103]);
  assert.deepEqual(issues(result.inFlight), [7101]);
  assert.deepEqual(issues(result.waiting), [7107]);
  assert.deepEqual(issues(result.removed), [7105]);
  assert.equal(result.warning, null);
  assert.equal(result.changes, undefined);
});

test('the rows take the statuses of their cards, and the row of a closed issue leaves the roadmap', async () => {
  const { journal } = await run();

  assert.deepEqual(journal.filter((line) => line.startsWith('row ')).sort(), [
    'row 7101 test',
    'row 7103 blocked',
    'row 7104 backlog',
    'row 7105 removed',
    'row 7107 owner',
  ]);
  const statuses = Object.fromEntries(service.state.rows.map((row) => [row.issue, row.status]));
  assert.deepEqual(statuses, { 7101: 'test', 7102: 'todo', 7103: 'blocked', 7104: 'backlog', 7106: 'todo', 7107: 'owner', 7108: 'todo', 7109: 'todo' });
});

test('with the board unreadable the queue goes by the rows and changes none of them', async () => {
  const rows = ROWS.map((row) => ({ ...row, status: row.issue === 7101 ? 'test' : 'todo' }));

  const { result, journal } = await run({ rows, failing: ['gh project item-list'] });

  assert.match(result.warning, /board is not readable/);
  assert.deepEqual(issues(result.inFlight), [7101]);
  assert.deepEqual(journal.filter((line) => line.startsWith('row ') && !line.endsWith('removed')), []);
});
