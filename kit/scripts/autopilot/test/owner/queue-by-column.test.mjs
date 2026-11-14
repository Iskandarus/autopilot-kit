import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const LEFTOVER = 'needs-owner';
const OPEN = (labels) => ({ state: 'OPEN', labels, body: '## Files / modules\n\n- `docs/x.md`\n' });

let service;

afterEach(() => service.close());

async function next({ board, issues = {}, blockers = {} }) {
  service = await fakeService({ rows: Object.keys(board).map((issue) => ({ issue: Number(issue), title: 'Task' })) });
  const full = Object.fromEntries(Object.keys(board).map((issue) => [issue, issues[issue] ?? OPEN([])]));
  fakeGitHub({ board, issues: full, blockers });
  const result = await steps.next({ ...mainFolder(), service: connect({ url: service.url, token: service.token }) });
  return (list) => result[list].map((row) => row.issue);
}

test('TC-drop-needs-owner-label-03 next lists a card by its column alone, whatever label it carries', async () => {
  const listed = await next({
    board: { 8001: 'Waiting for owner', 8002: 'In review', 8003: 'Todo', 8004: 'Blocked' },
    issues: { 8002: OPEN([LEFTOVER]), 8003: OPEN([LEFTOVER]), 8004: OPEN([LEFTOVER]) },
  });

  assert.deepEqual(listed('waiting'), [8001]);
  assert.deepEqual(listed('inFlight'), [8002]);
  assert.deepEqual(listed('todo'), [8003]);
  assert.deepEqual(listed('blocked'), [8004]);
  assert.deepEqual(listed('backlog'), []);
});

test('TC-drop-needs-owner-label-03 a Backlog row is held back only by on-hold or an open blocker', async () => {
  const listed = await next({
    board: { 8101: 'Backlog', 8102: 'Backlog', 8103: 'Backlog', 8104: 'Backlog', 8105: 'Backlog' },
    issues: { 8102: OPEN(['on-hold']), 8105: OPEN([LEFTOVER]) },
    blockers: { 8103: [[8199, 'open']], 8104: [[8198, 'closed']] },
  });

  assert.deepEqual(listed('backlog').toSorted(), [8101, 8104, 8105]);
  assert.deepEqual(listed('waiting'), []);
});
