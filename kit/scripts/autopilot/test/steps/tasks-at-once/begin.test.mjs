import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { worktreePath } from '../../../parallel/worktrees.mjs';
import { ServiceError } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { BEGUN, BRANCH, arrange, begun, inWork, row } from './support.mjs';

let service;

afterEach(() => service.close());

const FULL = 'The limit of tasks at once is 3 and it is reached, so issue 7010 was not begun and nothing changed. In work: 7001 (In progress), 7002 (In review), 7003 (Ready for test). Begin it when one of them leaves those columns; change the limit only when the user asks.';

async function begin(rows, flags = [], branch = BRANCH) {
  const arranged = await arrange(rows);
  ({ service } = arranged);
  const result = await steps.begin(arranged.context, [String(BEGUN), branch, ...flags]);
  return { ...arranged, result };
}

function assertNothingMade({ github, journal, context, result }, branch = BRANCH) {
  assert.equal(result.ok, false);
  assert.deepEqual(github.commands.filter((line) => /^git (worktree add|switch)/.test(line)), []);
  assert.deepEqual(journal.filter((line) => line.startsWith(`board ${BEGUN}`) || line.startsWith(`row ${BEGUN}`)), []);
  assert.equal(github.board.get(BEGUN), 'Todo');
  assert.equal(existsSync(worktreePath(context.root, branch)), false);
}

test('TC-tasks-at-once-02 begin past the limit names the tasks that hold the places and creates nothing', async () => {
  const arranged = await begin([...inWork, begun]);

  const { result } = arranged;
  assert.equal(result.full, true);
  assert.equal(result.atOnce, 3);
  assert.deepEqual(result.holding, [{ issue: 7001, title: 'Pause upload', status: 'In progress' }, { issue: 7002, title: 'Rename spaces', status: 'In review' }, { issue: 7003, title: 'Fix login', status: 'Ready for test' }]);
  assert.equal(result.reason, FULL);
  assertNothingMade(arranged);
  assert.deepEqual(arranged.service.state.rows.map(({ issue, status }) => [issue, status]), [[7001, 'progress'], [7002, 'review'], [7003, 'readytest'], [BEGUN, 'todo']]);
});

test('TC-tasks-at-once-02 begin --here past the limit is refused the same and the main folder stays on main', async () => {
  const arranged = await begin([...inWork, begun], ['--here'], 'docs/new-thing');

  assert.equal(arranged.result.full, true);
  assert.equal(arranged.result.reason, FULL);
  assertNothingMade(arranged, 'docs/new-thing');
  assert.equal(arranged.github.branch, 'main');
});

test('TC-tasks-at-once-02 begin with a roadmap that cannot be read asks to call it again and changes nothing', async () => {
  const arranged = await arrange([begun]);
  ({ service } = arranged);
  const context = { ...arranged.context, service: { ...arranged.context.service, roadmap: async () => { throw new ServiceError('GET /api/roadmap answered 503: not answering', 503); } } };

  const result = await steps.begin(context, [String(BEGUN), BRANCH]);

  assert.equal(result.retry, true);
  assert.match(result.reason, /^The roadmap is not readable, so the tasks at work could not be counted and issue 7010 was not begun: GET \/api\/roadmap answered 503: not answering\. Call begin again\.$/);
  assertNothingMade({ ...arranged, context, result });
});

test('TC-tasks-at-once-02 the limit 1 with one task in work reaches it', async () => {
  const arranged = await arrange([row(7001, 'progress'), begun]);
  ({ service } = arranged);
  const previous = useConfig({ ...config(), tasks: { atOnce: 1 } });

  const result = await steps.begin(arranged.context, [String(BEGUN), BRANCH]).finally(() => useConfig(previous));

  assert.equal(result.full, true);
  assert.match(result.reason, /^The limit of tasks at once is 1 and it is reached/);
});

test('TC-tasks-at-once-02 a limit lowered to 2 below four tasks in work names all four', async () => {
  const arranged = await arrange([...inWork, row(7004, 'test'), begun]);
  ({ service } = arranged);
  const previous = useConfig({ ...config(), tasks: { atOnce: 2 } });

  const result = await steps.begin(arranged.context, [String(BEGUN), BRANCH]).finally(() => useConfig(previous));

  assert.deepEqual(result.holding.map(({ issue }) => issue), [7001, 7002, 7003, 7004]);
});

test('TC-tasks-at-once-03 a task whose own row holds a place goes on, as a cut session continued', async () => {
  const arranged = await arrange([row(7001, 'progress'), row(7002, 'review'), row(7003, 'test')]);
  ({ service } = arranged);

  const result = await steps.begin(arranged.context, ['7002', 'flutter/rename']);

  assert.equal(result.ok, true);
  assert.equal(arranged.github.board.get(7002), 'In progress');
});

const FREE_EXAMPLES = [
  { name: 'two of three places held', rows: [row(7001, 'progress'), row(7002, 'review')] },
  { name: 'tasks only in columns that hold no place', rows: [row(7001, 'owner'), row(7002, 'blocked'), row(7003, 'backlog'), row(7005, 'todo'), row(7006, 'done'), row(7007, 'cancelled')] },
];
for (const { name, rows } of FREE_EXAMPLES) {
  test(`TC-tasks-at-once-03 begin goes through with ${name}`, async () => {
    const { result } = await begin([...rows, begun]);

    assert.equal(result.ok, true);
  });
}

test('TC-tasks-at-once-03 a task sent back waits for a free place and goes on once one is free', async () => {
  const arranged = await arrange([...inWork, row(7004, 'todo', ['reopened']), begun]);
  ({ service } = arranged);

  const refused = await steps.begin(arranged.context, ['7004', 'flutter/sent-back']);
  await service.client().setRowStatus(7003, 'done');
  const allowed = await steps.begin(arranged.context, ['7004', 'flutter/sent-back']);

  assert.equal(refused.full, true);
  assert.equal(allowed.ok, true);
});

const NOT_COUNTED = 'The service is not set up, so the tasks at work were not counted.';
const four = [...inWork, row(7004, 'test'), begun];

for (const flags of [[], ['--here']]) {
  test(`TC-tasks-at-once-07 with no service set up begin ${flags.join(' ') || 'in a worktree'} goes on, warns and reads no roadmap`, async () => {
    const arranged = await arrange(four);
    ({ service } = arranged);
    const unset = { ...arranged.context.service, configured: false, roadmap: async () => { throw new Error('the roadmap must not be read'); } };

    const result = await steps.begin({ ...arranged.context, service: unset }, [String(BEGUN), flags.length ? 'docs/seven' : 'core/seven', ...flags]);

    assert.equal(result.ok, true);
    assert.equal(result.warning, NOT_COUNTED);
  });
}

test('TC-tasks-at-once-07 with no service at all begin goes on and warns', async () => {
  const arranged = await arrange(four);
  ({ service } = arranged);

  const result = await steps.begin({ ...arranged.context, service: undefined }, [String(BEGUN), 'core/seven']);

  assert.equal(result.ok, true);
  assert.equal(result.warning, NOT_COUNTED);
});

test('TC-tasks-at-once-07 an unreadable state file leaves the configured limit and the full answer says so', async () => {
  const arranged = await arrange(four);
  ({ service } = arranged);
  mkdirSync(join(arranged.context.stateDir, 'service.json'), { recursive: true });

  const result = await steps.begin(arranged.context, [String(BEGUN), 'core/seven']);

  assert.equal(result.full, true);
  assert.equal(result.atOnce, 3);
  assert.equal(result.warning, 'The set number of tasks at once could not be read, so the configured 3 is used.');
  assertNothingMade({ ...arranged, result }, 'core/seven');
});
