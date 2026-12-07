import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { BASE_ISSUES, WIDER_ISSUES, setup } from './support.mjs';

let service;

afterEach(() => service.close());

async function fixture(options) {
  const made = await setup(options);
  service = made.service;
  return made;
}

const order = () => service.state.rows.map((row) => row.issue);

test('TC-unplaced-tasks-05 place adds rows at their final positions with the status of the column and moves a card with no status to Backlog', async () => {
  const { context, github } = await fixture({ rows: [20, 30, 40], board: { 20: 'In progress', 30: 'Done', 40: 'Todo', 48: 'Todo', 5: '' }, issues: BASE_ISSUES() });

  const first = await steps.place(context, ['48', '2', 'unblocks the others']);
  const second = await steps.place(context, ['5', '5', 'someday']);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.deepEqual(order(), [20, 48, 30, 40, 5]);
  const statuses = Object.fromEntries(service.state.rows.map((row) => [row.issue, row.status]));
  assert.equal(statuses[48], 'todo');
  assert.equal(statuses[5], 'backlog');
  assert.equal(github.board.get(5), 'Backlog');
  assert.equal(github.board.get(48), 'Todo');
  assert.equal(service.state.added[0].reason, 'unblocks the others');
  const listing = await steps.unplaced(context);
  assert.deepEqual(listing.missing, []);
});

test('TC-unplaced-tasks-06 place answers already for a row that is there and refuses an issue off the board, a closed one and a bad position', async () => {
  const { context } = await fixture({ rows: [20, 48], board: { 20: 'Todo', 48: 'Todo', 91: 'Todo' }, issues: WIDER_ISSUES() });

  const already = await steps.place(context, ['48', '1', 'x']);

  assert.equal(already.already, true);
  assert.deepEqual(order(), [20, 48]);
  for (const args of [['11', '1', 'x'], ['91', '1', 'x'], ['48', '0', 'x'], ['48', 'two', 'x']]) {
    const refused = await steps.place(context, args);
    assert.equal(refused.ok, false, args.join(' '));
    assert.ok(refused.reason.length > 0, args.join(' '));
  }
  assert.deepEqual(order(), [20, 48]);
  assert.deepEqual(service.state.added, []);
});
