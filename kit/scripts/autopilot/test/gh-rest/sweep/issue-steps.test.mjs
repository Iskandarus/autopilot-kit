import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { answering } from '../../gh-burst/support.mjs';
import { listing, project } from '../../newer-kit/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { closeService, f20, runNext } from '../../steps/next-read/fixture.mjs';
import { BASE_BLOCKERS, BASE_ISSUES, BASE_PARENTS, BOARD, ORDER, setup } from '../../steps/unplaced/support.mjs';
import { boardLines, issueOrPullLines, recordGh } from './record.mjs';
import { BOARD_BEFORE } from './board-before.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };
const KIT_TASK_TITLE = 'Move the installed autopilot kit to v7';

let services = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  await closeService();
});

async function world({ rows = [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }], ...github } = {}) {
  const journal = [];
  const service = await fakeService({ journal, rows });
  services.push(service);
  const model = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: 'Waiting for owner' }, ...github });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { journal, service, github: model, context, record: recordGh() };
}

function assertSweep(name, record) {
  assert.deepEqual(record.issueOrPull(), [], name);
  assert.deepEqual(record.board(), BOARD_BEFORE[name], name);
}

test('TC-rest-pull-reads-05 ask 7012 sends no gh issue or gh pr command and the board commands as before', async () => {
  const { context, record } = await world({ board: { [ISSUE]: 'In progress' }, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'progress' }] });

  const result = await steps.ask(context, [String(ISSUE), 'Ship the pause?']);

  assert.equal(result.ok, true);
  assertSweep('ask', record);
});

test('TC-rest-pull-reads-05 place 48 sends no gh issue or gh pr command and the board commands as before', async () => {
  const made = await setup({ rows: [20], board: { 20: 'Todo', 48: 'Todo', 91: 'Todo' }, issues: { 48: { state: 'OPEN', labels: ['reopened'], title: 'Pause an upload' } } });
  services.push(made.service);
  const record = recordGh();

  const result = await steps.place(made.context, ['48', '1', 'unblocks the others']);

  assert.deepEqual(result, { ok: true, issue: 48, position: 1, status: 'todo', cardMoved: false, already: false });
  assertSweep('place', record);
});

test('TC-rest-pull-reads-05 unplaced sends no gh issue or gh pr command and the board commands as before', async () => {
  const made = await setup({ rows: [20, 30], board: BOARD, itemOrder: ORDER, issues: BASE_ISSUES(), blockers: BASE_BLOCKERS, parents: BASE_PARENTS });
  services.push(made.service);
  const record = recordGh();

  const result = await steps.unplaced(made.context);

  assert.equal(result.ok, true);
  assert.deepEqual(result.missing.map(({ issue }) => issue), [48, 49, 5]);
  assertSweep('unplaced', record);
});

test('TC-rest-pull-reads-05 next with the rows batch refused sends no gh issue or gh pr command and the board commands as before', async () => {
  const { result, calls, requests } = await runNext({ ...f20(), rowsReadRefusal: 'GraphQL: API rate limit already exceeded for user ID 1' });

  assert.ok(result.warning.startsWith("The project board is not readable, so the roadmap rows' copies of the statuses are used: "), result.warning);
  assert.deepEqual(issueOrPullLines(calls), []);
  assert.deepEqual(boardLines(calls.map((line) => ({ line }))), BOARD_BEFORE.next);
  assert.ok(requests.length > 0);
});

test('TC-rest-pull-reads-05 begin from Backlog sends no gh issue or gh pr command and the board commands as before', async () => {
  const { github, context, record } = await world({ board: { [ISSUE]: 'Backlog' }, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'backlog' }] });

  const result = await steps.begin(context, [String(ISSUE), 'ops/demo-card']);

  assert.equal(result.ok, true);
  assert.equal(github.board.get(ISSUE), 'In progress');
  assertSweep('begin', record);
});

for (const [name, kind, data, check] of [
  ['answer', 'answer', { issue: ISSUE, data: { option: 1, text: 'Use the second name.' } }, (result) => assert.deepEqual(result.todo.map((row) => row.issue), [ISSUE])],
  ['send_back', 'send_back', { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } }, (result) => assert.deepEqual(result.reopened.map((row) => row.issue), [ISSUE])],
  ['note', 'note', { issue: ISSUE, data: { text: `#${ISSUE} the lock screen flickers` } }, (result) => assert.deepEqual(result.notes.map((note) => note.issue), [ISSUE])],
  ['merge', 'merge', { issue: ISSUE, pr: PR, data: MERGED }, (result) => assert.deepEqual(result.merged.map(({ pr, issue }) => ({ pr, issue })), [{ pr: PR, issue: ISSUE }])],
]) {
  test(`TC-rest-pull-reads-05 the events ${name} of 7012 sends no gh issue or gh pr command and the board commands as before`, async () => {
    const { service, context } = await world({ pulls: { [PR]: { branch: BRANCH, closes: [ISSUE] } } });
    worktreeFolder(context.root, BRANCH);
    service.addEvent(kind, data);
    const record = recordGh();

    const result = await steps.next(context);

    check(result);
    assert.deepEqual(result.failed, []);
    assertSweep(`event ${name}`, record);
  });
}

test('TC-rest-pull-reads-05 test-on sends no gh issue or gh pr command and the board commands as before', async () => {
  const { context, record } = await world({ board: { [ISSUE]: 'In test' } });

  assert.deepEqual(await steps['test-on'](context, [String(ISSUE), 'Mobile']), { ok: true, testOn: 'Mobile' });
  assert.deepEqual(await steps['test-on'](context, [String(ISSUE)]), { ok: true, testOn: 'Mobile' });
  assertSweep('test-on', record);
});

test('TC-rest-pull-reads-05 start with a kit update sends no gh issue or gh pr command and the board commands as before', async () => {
  const found = await project({ remote: { stdout: listing('v7') } });
  services.push(found.service);
  const inner = replaceRunner(null);
  replaceRunner((command, args, options) => (command === 'gh' && args[1]?.startsWith('search/issues') ? answering(JSON.stringify({ total_count: 1, items: [{ number: 812, title: KIT_TASK_TITLE }] })) : inner(command, args, options)));
  const record = recordGh();

  const result = await found.start();

  assert.deepEqual(result.kitUpdate, { current: 'v6', latest: 'v7', task: 812 });
  assertSweep('start', record);
});
