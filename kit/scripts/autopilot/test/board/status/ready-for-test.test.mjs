import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 7601;
const OLD_STATUSES = ['Backlog', 'Todo', 'In progress', 'In review', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled'];

let service;
let github;
let context;

async function arrange(options, rows = []) {
  service = await fakeService({ rows });
  github = fakeGitHub(options);
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
}

afterEach(() => service.close());

test('TC-ready-for-test-status-01 start adds the column between In review and In test and every card keeps its status', async () => {
  const board = { 1: 'Todo', 2: 'In review', 3: 'In test' };
  await arrange({ board, statusOptions: OLD_STATUSES });

  const result = await steps.start(context);

  assert.deepEqual(github.options.status, ['Backlog', 'Todo', 'In progress', 'In review', 'Ready for test', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled']);
  assert.deepEqual(Object.fromEntries(github.board), { 1: 'Todo', 2: 'In review', 3: 'In test' });
  assert.ok(result.warnings.includes('Added project statuses: Ready for test.'));
  assert.equal(result.valuesLeft, undefined);
  assert.equal(existsSync(heldFile(context.root, 'Status')), false);
});

test('TC-ready-for-test-status-01 the rewrite keeps the colour of the options that were there and sends no option id', async () => {
  await arrange({ board: { 1: 'Todo' }, statusOptions: OLD_STATUSES });

  await steps.start(context);

  const sent = github.rewrites[0].options;
  assert.deepEqual(sent.find((option) => option.name === 'In review'), { name: 'In review', color: 'BLUE', description: '' });
  assert.deepEqual(sent.find((option) => option.name === 'Ready for test'), { name: 'Ready for test', color: 'GRAY', description: '' });
});

test('TC-ready-for-test-status-03 a card in Ready for test is in flight, keeps the shift open and is reached by the status step', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' } }, [{ issue: ISSUE, title: 'Demo', status: 'todo' }]);

  const moved = await steps.status(context, [String(ISSUE), 'readytest']);

  assert.equal(moved.ok, true);
  assert.equal(moved.row, true);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
  assert.equal(service.state.rows[0].status, 'readytest');

  const lists = await steps.next(context);

  assert.deepEqual(lists.inFlight.map((row) => row.issue), [ISSUE]);
  assert.deepEqual(lists.inFlight[0].status, 'Ready for test');
  assert.deepEqual(lists.todo, []);

  const shift = await steps.settled(context, [`shift=${ISSUE}`]);

  assert.deepEqual(shift, { ok: true, settled: false, open: [{ issue: ISSUE, status: 'Ready for test', reason: 'ready_for_test' }] });
});

test('TC-ready-for-test-status-03 a row that lags the board takes the new status from next', async () => {
  await arrange({ board: { [ISSUE]: 'Ready for test' } }, [{ issue: ISSUE, title: 'Demo', status: 'review' }]);

  await steps.next(context);

  assert.equal(service.state.rows[0].status, 'readytest');
});

test('TC-ready-for-test-status-03 with the board unreadable the row copy of readytest still reads as in flight', async () => {
  await arrange({ board: { [ISSUE]: 'Ready for test' }, failing: ['gh project item-list'] }, [{ issue: ISSUE, title: 'Demo', status: 'readytest' }]);

  const lists = await steps.next(context);

  assert.deepEqual(lists.inFlight.map((row) => [row.issue, row.status]), [[ISSUE, 'Ready for test']]);
});
