import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { closeService, f20, filesOf, runNext } from './fixture.mjs';

const EVENTS = { notes: [], merged: [], notMerged: [], answered: [], skipped: [], failed: [] };
const row = (issue, status) => ({ issue, title: `Task ${issue}`, status });
const marked = (issue, blockedBy = []) => ({ ...row(issue, 'Todo'), overlaps: [], blockedBy });

const answerOf = (blockedBy) => ({
  reopened: [marked(8009, blockedBy)],
  todo: [8001, 8002, 8003, 8004, 8005].map((issue) => marked(issue, blockedBy)),
  backlog: [],
  blocked: [row(8014, 'Blocked'), row(8015, 'Blocked')],
  noCard: [row(8020, '')],
  inFlight: [row(8010, 'In progress'), row(8011, 'In progress'), row(8012, 'In test')],
  waiting: [row(8013, 'Waiting for owner')],
  removed: [{ issue: 8018, title: 'Task 8018' }, { issue: 8019, title: 'Task 8019' }],
  places: { atOnce: 3, source: 'configuration', held: 3, free: 0 },
  warning: null,
  ...EVENTS,
});

const ROWS_SENT = ['row 8010 progress', 'row 8011 progress', 'row 8013 owner', 'row 8014 blocked', 'row 8015 blocked', 'row 8016 backlog', 'row 8017 backlog', 'row 8018 removed', 'row 8019 removed'];

function blockedAndOverlapping() {
  const fixture = f20();
  fixture.issues[8016].body = filesOf(8010);
  const blockers = Object.fromEntries([8001, 8002, 8003, 8004, 8005, 8006, 8007, 8008, 8009].map((issue) => [issue, [[8100, 'open']]]));
  return { ...fixture, blockers };
}

const EXAMPLES = [
  ['the 20-row roadmap', f20, answerOf([])],
  ['every Todo row blocked by an open issue and a Backlog row on an in-flight file', blockedAndOverlapping, answerOf([8100])],
];

afterEach(() => closeService());

for (const [name, fixture, expected] of EXAMPLES) {
  test(`TC-batched-next-read-01 next answers as before over ${name}`, async () => {
    const { result, rowsSent } = await runNext(fixture());

    assert.deepEqual(result, expected);
    assert.deepEqual(rowsSent, ROWS_SENT);
  });
}

const open = (...numbers) => Object.fromEntries(numbers.map((issue) => [issue, { state: 'OPEN', labels: [], body: filesOf(issue) }]));
const todoRows = (...numbers) => numbers.map((issue) => ({ issue, title: `Task ${issue}`, status: 'todo' }));
const listed = (list) => list.map(({ issue, status }) => [issue, status]);

test('TC-batched-next-read-04 a card only on project 7 is no card, and of two cards the one on this project gives the status', async () => {
  const foreignCards = { 8301: [{ project: 7, status: 'Done' }], 8302: [{ project: 7, status: 'Done' }] };

  const { result } = await runNext({ rows: todoRows(8301, 8302), issues: open(8301, 8302), board: { 8302: 'Todo' }, foreignCards });

  assert.deepEqual(listed(result.noCard), [[8301, '']]);
  assert.deepEqual(listed(result.todo), [[8302, 'Todo']]);
});

test('a card on a project of the same number under another owner is not the card of this project', async () => {
  const foreignCards = { 8303: [{ project: 1, owner: 'someone-else', status: 'Done' }] };

  const { result } = await runNext({ rows: todoRows(8303), issues: open(8303), foreignCards });

  assert.deepEqual(listed(result.noCard), [[8303, '']]);
});

test('TC-batched-next-read-06 an issue the batch does not resolve is read on its own and answers as before, and the batch is not taken for a refusal', async () => {
  const fixture = f20();
  fixture.rows.push({ issue: 8021, title: 'Task 8021', status: 'todo' });
  fixture.issues[8021] = { state: 'OPEN', labels: [], missing: true };

  const { result, calls, model } = await runNext({ ...fixture, failing: ['gh api repos/{owner}/{repo}/issues/8021'] });

  assert.deepEqual(result, { ...EVENTS, ok: false, reason: 'The issues of the roadmap rows are not readable: refused by the test: gh api repos/{owner}/{repo}/issues/8021' });
  assert.equal(model.rowsReads, 1);
  assert.deepEqual(calls, ['gh api graphql --input -', 'gh api repos/{owner}/{repo}/issues/8021']);
});

const ALONE_READ = [
  'gh api graphql --input -',
  'gh api repos/{owner}/{repo}/issues/8401',
  'gh api graphql -F query=@- -F owner=example-owner -F name=example-project -F number=8401',
  'gh api repos/{owner}/{repo}/issues/8401',
  'gh api repos/{owner}/{repo}/issues/8401/dependencies/blocked_by',
  'gh api repos/{owner}/{repo}/issues/8402/dependencies/blocked_by',
];

const INCOMPLETE = [
  ['its cards', 'projectItems', [], { reopened: [], todo: [[8401, 'Todo'], [8402, 'Todo']] }],
  ['its labels', 'labels', ['reopened'], { reopened: [[8401, 'Todo']], todo: [[8402, 'Todo']] }],
];

for (const [name, field, labels, expected] of INCOMPLETE) {
  test(`TC-batched-next-read-07 an issue the failed batch answers without ${name} is read on its own, and the other row is taken from the batch`, async () => {
    const issues = open(8401, 8402);
    Object.assign(issues[8401], { labels, nulled: [field] });

    const { result, calls } = await runNext({ rows: todoRows(8401, 8402), issues, board: { 8401: 'Todo', 8402: 'Todo' } });

    assert.deepEqual({ reopened: listed(result.reopened), todo: listed(result.todo) }, expected);
    assert.deepEqual(result.noCard, []);
    assert.deepEqual(calls, ALONE_READ);
  });
}

test('next reads the card of its own for a row the failed batch answers without its status, and takes the other row from the batch', async () => {
  const issues = open(8401, 8402);
  issues[8401].nulled = ['projectItems.nodes.0.status'];

  const { result, calls } = await runNext({ rows: todoRows(8401, 8402), issues, board: { 8401: 'In progress', 8402: 'Todo' } });

  assert.deepEqual({ inFlight: listed(result.inFlight), todo: listed(result.todo) }, { inFlight: [[8401, 'In progress']], todo: [[8402, 'Todo']] });
  assert.deepEqual(calls.filter((line) => line.includes('graphql')), ALONE_READ.filter((line) => line.includes('graphql')));
});

test('next answers as from a whole batch when the failed one lost only the cards of another project, and reads no row alone', async () => {
  const numbers = [8401, 8402, 8403];
  const answered = (nulled) => {
    const issues = open(...numbers);
    for (const number of numbers) issues[number].nulled = nulled;
    const foreignCards = Object.fromEntries(numbers.map((number) => [number, [{ project: 7, status: 'Done' }]]));
    const rows = todoRows(...numbers).map((item) => (item.issue === 8403 ? { ...item, status: 'readytest' } : item));
    return runNext({ rows, issues, foreignCards, board: { 8401: 'Todo', 8402: 'In progress', 8403: 'Ready for test' }, testOn: { 8403: 'Desktop' } });
  };
  const whole = await answered([]);
  await closeService();

  const { result, calls } = await answered(['projectItems.nodes.0']);

  assert.deepEqual(result, whole.result);
  assert.deepEqual([listed(result.todo), listed(result.inFlight), result.testersToStart], [[[8401, 'Todo']], [[8402, 'In progress'], [8403, 'Ready for test']], ['desktop']]);
  assert.deepEqual(calls, ['gh api graphql --input -', 'gh api repos/{owner}/{repo}/issues/8401/dependencies/blocked_by']);
});

test('next takes a card with no status from a whole batch as one in Todo and reads nothing more for it', async () => {
  const { result, calls } = await runNext({ rows: todoRows(8401), issues: open(8401), board: { 8401: '' } });

  assert.deepEqual(listed(result.todo), [[8401, '']]);
  assert.deepEqual(calls, ['gh api graphql --input -', 'gh api repos/{owner}/{repo}/issues/8401/dependencies/blocked_by']);
});

test('TC-batched-next-read-08 an archived card counts with its status', async () => {
  const { result } = await runNext({ rows: todoRows(8501, 8502), issues: open(8501, 8502), board: { 8501: 'In progress', 8502: 'Todo' }, archived: [8501] });

  assert.deepEqual(listed(result.inFlight), [[8501, 'In progress']]);
  assert.deepEqual(listed(result.todo), [[8502, 'Todo']]);
  assert.deepEqual(result.noCard, []);
});
