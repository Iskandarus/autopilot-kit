import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { BASE_BLOCKERS, BASE_ISSUES, BASE_PARENTS, BOARD, ORDER, WIDER_BOARD, WIDER_ISSUES, boardWrites, setup } from './support.mjs';

let service;

afterEach(() => service.close());

async function unplaced(options) {
  const fixture = await setup(options);
  service = fixture.service;
  return { result: await steps.unplaced(fixture.context), ...fixture };
}

const numbers = (list) => list.map((entry) => entry.issue);

test('TC-unplaced-tasks-01 lists the open board issues with no row in board order, with their status, labels, parent, open blockers and files', async () => {
  const { result } = await unplaced({ rows: [20, 30], board: BOARD, itemOrder: ORDER, issues: BASE_ISSUES(), blockers: BASE_BLOCKERS, parents: BASE_PARENTS });

  assert.equal(result.ok, true);
  assert.deepEqual(numbers(result.missing), [48, 49, 5]);
  const [first, second, third] = result.missing;
  assert.equal(first.status, 'Todo');
  assert.equal(first.rowStatus, 'todo');
  assert.deepEqual(first.files, ['kit/scripts/autopilot/skill.mjs']);
  assert.deepEqual(second.blockedBy, [48]);
  assert.equal(second.parent, 40);
  assert.deepEqual(third.labels, ['on-hold', 'ops']);
  assert.equal(third.rowStatus, 'backlog');
  assert.match(first.body, /Files \/ modules/);
  assert.deepEqual(result.rows, [{ issue: 20, position: 1, title: 'Row 20', status: 'todo' }, { issue: 30, position: 2, title: 'Row 30', status: 'todo' }]);
});

test('TC-unplaced-tasks-02 skips other repositories, closed issues, drafts, plain parents and finished cards, and names none of the placed or off-board ones', async () => {
  const { result } = await unplaced({
    rows: [20, 30],
    board: WIDER_BOARD,
    itemOrder: [48, 49, 5, 94],
    issues: WIDER_ISSUES(),
    blockers: BASE_BLOCKERS,
    parents: { ...BASE_PARENTS, 94: 93, 95: 93 },
    cardRepositories: { 90: 'other/repo' },
    drafts: ['Draft 92'],
  });

  assert.deepEqual(numbers(result.missing), [48, 49, 5, 94]);
  assert.equal(result.missing[3].parent, 93);
  const reasons = Object.fromEntries(result.skipped.map(({ issue, title, reason }) => [issue ?? title, reason]));
  assert.deepEqual(reasons, { 90: 'other-repository', 91: 'closed', 'Draft 92': 'draft', 93: 'parent', 96: 'finished' });
  const named = JSON.stringify([...result.missing, ...result.skipped]);
  assert.doesNotMatch(named, /"issue":(11|20)[,}]/);
});

test('TC-unplaced-tasks-03 a refused board read lists nothing and a failed blocker read leaves blockedBy null, both without a write', async () => {
  const refused = await unplaced({ rows: [20], board: BOARD, issues: BASE_ISSUES(), itemListRefusal: 'GraphQL: API rate limit already exceeded' });

  assert.equal(refused.result.ok, false);
  assert.match(refused.result.reason, /project board is not readable.*rate limit already exceeded/);
  assert.equal(refused.result.missing, undefined);
  assert.deepEqual(refused.service.state.requests, ['GET /api/roadmap']);
  assert.deepEqual(boardWrites(refused.journal), []);
  await service.close();

  const warned = await unplaced({ rows: [20, 30], board: BOARD, itemOrder: ORDER, issues: BASE_ISSUES(), blockers: BASE_BLOCKERS, failing: ['gh api repos/{owner}/{repo}/issues/49/dependencies'] });

  assert.equal(warned.result.ok, true);
  assert.equal(warned.result.missing.find((entry) => entry.issue === 49).blockedBy, null);
  assert.equal(warned.result.warnings.length, 1);
  assert.match(warned.result.warnings[0], /issue 49/);
  assert.deepEqual(warned.service.state.requests, ['GET /api/roadmap']);
  assert.deepEqual(boardWrites(warned.journal), []);
});

test('TC-unplaced-tasks-04 with every open board issue on the roadmap, or an empty board, nothing is missing', async () => {
  const placed = await unplaced({ rows: [5, 20, 48], board: { 5: 'Backlog', 20: 'In progress', 48: 'Todo' }, issues: BASE_ISSUES() });

  assert.equal(placed.result.ok, true);
  assert.deepEqual(placed.result.missing, []);
  await service.close();

  const empty = await unplaced({ rows: [], board: {} });

  assert.equal(empty.result.ok, true);
  assert.deepEqual(empty.result.missing, []);
});
