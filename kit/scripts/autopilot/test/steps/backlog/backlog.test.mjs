import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const LEFTOVER = 'needs-owner';

let service;

async function run({ board, issues = {}, blockers = {}, failing = [], flight = [], title = 'Task' }) {
  const journal = [];
  const numbers = [...new Set([...Object.keys(board), ...flight.map((row) => String(row.issue))])];
  service = await fakeService({ journal, rows: numbers.map((issue) => ({ issue: Number(issue), title })) });
  const full = { ...board };
  for (const row of flight) {
    full[row.issue] = 'In progress';
    issues[row.issue] = { state: 'OPEN', labels: [], body: `## Files / modules\n\n- \`${row.file}\`\n` };
  }
  const github = fakeGitHub({ journal, board: full, issues, blockers, failing });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { context, github, journal, result: await steps.next(context) };
}

const issues = (list) => list.map((row) => row.issue);

afterEach(() => service.close());

test('TC-backlog-fallback-01 with Todo empty next lists the unblocked Backlog rows in the roadmap order', async () => {
  const { result } = await run({
    board: { 7201: 'Done', 7202: 'Backlog', 7203: 'Backlog', 7204: 'Backlog' },
    issues: { 7201: { state: 'CLOSED', labels: [] } },
    blockers: { 7202: [[7210, 'open']] },
  });

  assert.deepEqual(issues(result.backlog), [7203, 7204]);
  assert.deepEqual(result.todo, []);
  assert.deepEqual(result.reopened, []);
  assert.deepEqual(result.backlog.map((row) => row.blockedBy), [[], []]);
});

test('TC-backlog-fallback-01 with seven unblocked Backlog rows next lists only the first five in the roadmap order', async () => {
  const board = Object.fromEntries([7211, 7212, 7213, 7214, 7215, 7216, 7217].map((issue) => [issue, 'Backlog']));

  const { result } = await run({ board });

  assert.deepEqual(issues(result.backlog), [7211, 7212, 7213, 7214, 7215]);
});

const STARTS = [
  { name: '7301 Todo', board: { 7301: 'Todo' }, issues: {}, shown: [] },
  { name: '7302 reopened', board: { 7302: 'Todo' }, issues: { 7302: { state: 'OPEN', labels: ['reopened'] } }, shown: [] },
  { name: '7304 blocked', board: { 7304: 'Todo' }, blockers: { 7304: [[7399, 'open']] }, shown: [7303] },
  { name: '7305 overlapping', board: { 7305: 'Todo' }, issues: { 7305: { state: 'OPEN', labels: [], body: '## Files / modules\n\n- `app/lib/a.dart`\n' } }, flight: [{ issue: 7390, file: 'app/lib/a.dart' }], shown: [7303] },
];
for (const example of STARTS) {
  test(`TC-backlog-fallback-02 Backlog is offered only when no Todo row can start: ${example.name}`, async () => {
    const issues = { 7303: { state: 'OPEN', labels: [], body: '## Files / modules\n\n- `docs/x.md`\n' }, ...example.issues };
    const { result } = await run({ ...example, issues, board: { ...example.board, 7303: 'Backlog' } });

    assert.deepEqual(result.backlog.map((row) => row.issue), example.shown);
  });
}

test('TC-backlog-fallback-03 a Backlog row held by on-hold, a blocker or a failed lookup is offered nowhere; a leftover owner label holds nothing', async () => {
  const { result } = await run({
    board: { 7401: 'Backlog', 7402: 'Backlog', 7403: 'Backlog', 7404: 'Backlog', 7405: 'Backlog' },
    issues: { 7401: { state: 'OPEN', labels: [LEFTOVER] }, 7402: { state: 'OPEN', labels: ['on-hold'] } },
    blockers: { 7403: [[7410, 'open']], 7404: [[7411, 'closed']] },
    failing: ['gh api repos/{owner}/{repo}/issues/7405/dependencies'],
  });

  assert.deepEqual(issues(result.backlog), [7401, 7404]);
  for (const list of [result.reopened, result.todo, result.blocked, result.inFlight, result.waiting]) assert.deepEqual(list, []);
  assert.equal(result.ok, undefined);
  assert.match(result.warning, /issue 7405/);
});

test('TC-backlog-fallback-04 begin on a Backlog row comments where it came from, and on a Todo row says nothing', async () => {
  const first = await run({ board: { 7501: 'Backlog' } });

  const taken = await steps.begin(first.context, ['7501', 'ops/x']);

  assert.equal(taken.ok, true);
  assert.equal(first.github.board.get(7501), 'In progress');
  assert.deepEqual(first.github.comments.map((posted) => [posted.issue, posted.text]), [[7501, 'Taken from Backlog by the autopilot because Todo had nothing to start.']]);
  assert.equal(service.state.rows.find((row) => row.issue === 7501).status, 'progress');
  service.close();

  const second = await run({ board: { 7502: 'Todo' } });
  await steps.begin(second.context, ['7502', 'ops/y']);

  assert.deepEqual(second.github.comments, []);
});

test('TC-backlog-fallback-04 a failing comment on begin from Backlog still opens the task and reports the comment', async () => {
  const { context, github } = await run({ board: { 7511: 'Backlog' }, failing: ['gh api --method POST repos/{owner}/{repo}/issues/7511/comments'] });

  const taken = await steps.begin(context, ['7511', 'ops/z']);

  assert.equal(taken.ok, true);
  assert.equal(taken.comment.ok, false);
  assert.equal(typeof taken.comment.reason, 'string');
  assert.equal(github.board.get(7511), 'In progress');
});

const IDLE = [
  { name: 'Backlog rows held by on-hold or a blocker', board: { 7602: 'Backlog', 7603: 'Backlog' }, issues: { 7602: { state: 'OPEN', labels: ['on-hold'] } }, blockers: { 7603: [[7699, 'open']] } },
  { name: 'an empty roadmap', board: {} },
  { name: 'only Done rows', board: { 7604: 'Done' }, issues: { 7604: { state: 'CLOSED', labels: [] } } },
];
for (const example of IDLE) {
  test(`TC-backlog-fallback-05 nothing to take leaves every list empty: ${example.name}`, async () => {
    const { result } = await run(example);

    assert.deepEqual([result.reopened, result.todo, result.backlog], [[], [], []]);
  });
}
