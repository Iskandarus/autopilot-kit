import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { boardWrites, setup } from './support.mjs';

let service;

afterEach(() => service.close());

async function fixture(options) {
  const made = await setup(options);
  service = made.service;
  return made;
}

const ISSUES = () => ({
  48: { state: 'OPEN', labels: [] },
  60: { state: 'OPEN', labels: [], title: 'Stray', author: 'alice', association: 'OWNER' },
  61: { state: 'OPEN', labels: [], author: 'bob', association: 'NONE' },
  62: { state: 'OPEN', labels: [], pull: true },
  63: { state: 'CLOSED', labels: [] },
  90: { state: 'OPEN', labels: [] },
});

test('TC-unplaced-no-card-01 unplaced names the open issues with no card, pull requests and carded issues excepted, and writes nothing', async () => {
  const { context, journal } = await fixture({ rows: [48], board: { 48: 'Todo', 90: 'Done' }, issues: ISSUES() });

  const listing = await steps.unplaced(context);

  assert.equal(listing.ok, true);
  assert.deepEqual(listing.noCard, [
    { issue: 60, title: 'Stray', labels: [], author: 'alice', association: 'OWNER' },
    { issue: 61, title: 'Task 61', labels: [], author: 'bob', association: 'NONE' },
  ]);
  assert.deepEqual(boardWrites(journal), []);
});

test('TC-unplaced-no-card-02 place with --card adds the card in Backlog and the row, and without it refuses as before', async () => {
  const { context, github } = await fixture({ rows: [20, 30], board: { 20: 'Todo', 30: 'Todo' }, issues: { ...ISSUES(), 20: { state: 'OPEN', labels: [] }, 30: { state: 'OPEN', labels: [] } } });

  const added = await steps.place(context, ['60', '2', 'stray', '--card']);
  const refused = await steps.place(context, ['61', '3', 'x']);

  assert.deepEqual(added, { ok: true, issue: 60, position: 2, status: 'backlog', cardMoved: true, cardAdded: true, already: false });
  assert.equal(github.board.get(60), 'Backlog');
  assert.deepEqual(service.state.rows.map((row) => row.issue), [20, 60, 30]);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'Issue 61 is not on the project board, so it gets no row.');
  assert.equal(github.board.has(61), false);
  assert.equal(service.state.rows.length, 3);
});

test('TC-unplaced-no-card-03 a refused list read leaves the rest of the answer as it is and says so in noCardNotRead', async () => {
  const options = { rows: [48], board: { 48: 'Todo', 90: 'Done' }, issues: ISSUES() };
  const plain = await fixture(options);
  const baseline = await steps.unplaced(plain.context);
  await service.close();
  const { context } = await fixture({ ...options, failing: ['gh api --method GET repos/{owner}/{repo}/issues -F'] });

  const listing = await steps.unplaced(context);

  assert.equal(listing.ok, true);
  assert.deepEqual({ missing: listing.missing, rows: listing.rows, skipped: listing.skipped, warnings: listing.warnings }, { missing: baseline.missing, rows: baseline.rows, skipped: baseline.skipped, warnings: baseline.warnings });
  assert.equal(listing.noCard, undefined);
  assert.ok(listing.noCardNotRead.length > 0 && listing.noCardNotRead.length <= 300);
});

test('a card added before the service refuses the row is kept, and the same call again places the row with no second card', async () => {
  const { context, github, journal } = await fixture({ rows: [48], board: { 48: 'Todo' }, issues: ISSUES() });
  service.state.refused.add('row');

  const first = await steps.place(context, ['60', '1', 'stray', '--card']);
  service.state.refused.delete('row');
  const second = await steps.place(context, ['60', '1', 'stray', '--card']);

  assert.equal(first.ok, false);
  assert.equal(github.board.get(60), 'Backlog');
  assert.equal(second.ok, true);
  assert.equal(second.cardAdded, undefined);
  assert.deepEqual(service.state.rows.map((row) => row.issue), [60, 48]);
  assert.deepEqual(journal.filter((line) => line.startsWith('board 60')), ['board 60 Backlog']);
});

test('place --card for an issue that has a card places the row as without the flag', async () => {
  const { context } = await fixture({ rows: [48], board: { 48: 'Todo', 90: 'Todo' }, issues: ISSUES() });

  const answer = await steps.place(context, ['90', '2', 'why', '--card']);

  assert.deepEqual(answer, { ok: true, issue: 90, position: 2, status: 'todo', cardMoved: false, already: false });
});

test('place --card for a pull request refuses with its number and writes to neither the board nor the roadmap', async () => {
  const { context, github, journal } = await fixture({ rows: [48], board: { 48: 'Todo' }, issues: ISSUES() });

  const answer = await steps.place(context, ['62', '1', 'why', '--card']);

  assert.equal(answer.ok, false);
  assert.match(answer.reason, /62.*pull request/);
  assert.equal(github.board.has(62), false);
  assert.deepEqual(service.state.rows.map((row) => row.issue), [48]);
  assert.deepEqual(boardWrites(journal), []);
});

test('a card of another repository with the number of a local open issue does not hide that issue from noCard', async () => {
  const { context } = await fixture({ rows: [48], board: { 48: 'Todo', 61: 'Todo' }, issues: ISSUES(), cardRepositories: { 61: 'other/repo' } });

  const listing = await steps.unplaced(context);

  assert.deepEqual(listing.noCard.map((entry) => entry.issue), [60, 61, 90]);
});
