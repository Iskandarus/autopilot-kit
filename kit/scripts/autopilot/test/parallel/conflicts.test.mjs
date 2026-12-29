import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { markRows } from '../../parallel/rows/conflicts.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

let service;

const files = (...paths) => `## Files / modules\n\n${paths.map((path) => `- \`${path}\``).join('\n')}\n\n## Test cases\n\nNone (a fake issue)\n`;
const byIssue = (rows) => Object.fromEntries(rows.map((row) => [row.issue, row]));

async function next({ rows, board, issues, blockers, failing }) {
  service = await fakeService({ rows: rows.map((issue) => ({ issue, title: `Task ${issue}` })) });
  const open = Object.fromEntries(Object.entries(issues ?? {}).map(([number, issue]) => [number, { state: 'OPEN', labels: [], ...issue }]));
  fakeGitHub({ board, issues: open, blockers, failing });
  return steps.next({ ...mainFolder(), service: service.client() });
}

afterEach(async () => {
  await service?.close();
  service = null;
});

test('TC-token-economy-02 next marks the rows to take with the files they share with the tasks in flight', async () => {
  const result = await next({
    rows: [7302, 7303, 7304, 7305],
    board: { 7302: 'In progress', 7303: 'Todo', 7304: 'Todo', 7305: 'Todo' },
    issues: {
      7302: { body: files('scripts/autopilot/skill.mjs', 'docs/workflow/autopilot.md') },
      7303: { body: files('scripts/autopilot/') },
      7304: { body: files('app/lib/') },
      7305: { body: files('docs/workflow/autopilot.md') },
    },
  });

  const rows = byIssue(result.todo);
  assert.deepEqual(rows[7303].overlaps, [{ issue: 7302, files: ['scripts/autopilot/skill.mjs'] }]);
  assert.deepEqual(rows[7305].overlaps, [{ issue: 7302, files: ['docs/workflow/autopilot.md'] }]);
  assert.deepEqual(rows[7304].overlaps, []);
});

test('TC-token-economy-02 only backticked tokens with a slash count as paths', async () => {
  const result = await next({
    rows: [7302, 7303],
    board: { 7302: 'In progress', 7303: 'Todo' },
    issues: {
      7302: { body: '## Files / modules\n\n- `skill.mjs`, scripts/autopilot/skill.mjs\n' },
      7303: { body: files('scripts/autopilot/skill.mjs') },
    },
  });

  assert.deepEqual(result.todo[0].overlaps, []);
});

test('TC-token-economy-03 next marks a row with its open blockers and leaves it in todo', async () => {
  const result = await next({
    rows: [7306, 7309],
    board: { 7306: 'Todo', 7309: 'Todo' },
    blockers: { 7306: [[7307, 'open'], [7308, 'closed']] },
  });

  const rows = byIssue(result.todo);
  assert.deepEqual(rows[7306].blockedBy, [7307]);
  assert.deepEqual(rows[7309].blockedBy, []);
  assert.deepEqual(result.todo.map((row) => row.issue), [7306, 7309]);
});

test('TC-token-economy-04 next names what it could not read in the warning and still returns every list', async () => {
  const result = await next({
    rows: [7302, 7306, 7310],
    board: { 7302: 'In progress', 7306: 'Todo', 7310: 'Todo' },
    issues: { 7302: { body: files('app/lib/') }, 7306: { body: files('app/lib/main.dart') }, 7310: { body: '## Goal\n\nNothing listed.\n' } },
    failing: ['gh api repos/{owner}/{repo}/issues/7306/dependencies'],
  });

  const rows = byIssue(result.todo);
  assert.equal(result.inFlight.length, 1);
  assert.ok(!('blockedBy' in rows[7306]));
  assert.deepEqual(rows[7306].overlaps, [{ issue: 7302, files: ['app/lib/main.dart'] }]);
  assert.equal(rows[7310].overlaps, null);
  assert.match(result.warning, /dependencies of issue 7306 not readable/);
  assert.match(result.warning, /issue 7310 has no Files \/ modules/);
});

test('rows are marked without a read of their issues, those past the first five too', () => {
  const numbers = [7311, 7312, 7313, 7314, 7315, 7316];
  const blockers = Object.fromEntries(numbers.slice(0, 5).map((number) => [number, [[7307, 'open']]]));
  fakeGitHub({ issues: Object.fromEntries(numbers.map((number) => [number, { state: 'OPEN', labels: [], body: files('app/lib/') }])), blockers });
  const todo = numbers.map((issue) => ({ issue, title: `Task ${issue}`, status: 'Todo' }));

  const warnings = markRows(mainFolder().root, { reopened: [], todo, backlog: [], inFlight: [] });

  assert.deepEqual(warnings, []);
  assert.deepEqual(todo.map(({ issue, blockedBy }) => [issue, blockedBy]), numbers.map((number) => [number, number === 7316 ? [] : [7307]]));
});
