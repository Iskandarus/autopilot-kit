import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const OLD_STATUSES = ['Backlog', 'Todo', 'In progress', 'In review', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled'];
const OLD_AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer'];
const STATUSES = { 1: 'Todo', 2: 'In review', 3: 'In test', 4: 'Done', 5: 'Blocked' };
const AGENTS = { 1: 'flutter', 2: 'docs', 3: 'ops', 4: 'fixer', 5: 'design' };

const FIELDS = {
  Status: { options: { statusOptions: OLD_STATUSES }, values: () => github.board, expected: STATUSES, empty: (value) => value === '' },
  Agent: { options: { agentOptions: OLD_AGENTS }, values: () => github.agents, expected: AGENTS, empty: (value) => value === undefined },
};

let service;
let github;
let context;

async function arrange(field, rows = []) {
  service = await fakeService({ rows });
  github = fakeGitHub({ board: STATUSES, agents: AGENTS, ...FIELDS[field].options });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
}

const apiBack = () => {
  github.limitOut = false;
  github.refuseRestoresFrom = null;
  github.restoresSeen = 0;
};
const valuesNow = (field) => Object.fromEntries(Object.keys(FIELDS[field].expected).map((number) => [number, FIELDS[field].values().get(Number(number))]));
const heldNow = (field) => JSON.parse(readFileSync(heldFile(context.root, field), 'utf8'));

afterEach(() => service.close());

for (const field of Object.keys(FIELDS)) {
  test(`TC-ready-for-test-status-08 a cut in the restore of ${field} answers with what is left, keeps the values on disk and the next start finishes`, async () => {
    await arrange(field);
    github.refuseRestoresFrom = 3;

    const cut = await steps.start(context);

    const file = heldFile(context.root, field);
    assert.equal(cut.ok, false);
    assert.deepEqual(cut.valuesLeft, [{ field, left: 5, file }]);
    assert.ok(cut.warnings.some((warning) => warning.startsWith(`5 values of ${field} wait in ${file}`) && warning.includes('rate limit')));
    const { expected, empty } = FIELDS[field];
    assert.deepEqual(heldNow(field), Object.fromEntries(Object.entries(expected).map(([number, name]) => [`ITEM-${number}`, name])));
    assert.deepEqual([1, 2].map((number) => valuesNow(field)[number]), [expected[1], expected[2]]);
    assert.ok([3, 4, 5].every((number) => empty(valuesNow(field)[number])));

    apiBack();
    github.writeLog.length = 0;
    const finished = await steps.start(context);

    assert.deepEqual(github.writeLog, ['batch 3']);
    assert.deepEqual(valuesNow(field), expected);
    assert.equal(existsSync(file), false);
    assert.equal(finished.valuesLeft, undefined);
    assert.equal(github.rewrites.length, 1);
  });
}

test('TC-ready-for-test-status-08 a cut in Status stops start before it rewrites Agent', async () => {
  await arrange('Status');
  github.options.agent = [...OLD_AGENTS];
  github.refuseRestoresFrom = 3;

  await steps.start(context);

  assert.deepEqual(github.rewrites.map((rewrite) => rewrite.field), ['Status']);

  apiBack();
  await steps.start(context);

  assert.deepEqual(github.rewrites.map((rewrite) => rewrite.field), ['Status', 'Agent']);
  assert.deepEqual(valuesNow('Status'), STATUSES);
  assert.deepEqual(valuesNow('Agent'), AGENTS);
});

test('TC-ready-for-test-status-08 a start while the API is still out keeps every value on disk', async () => {
  await arrange('Status');
  github.refuseRestoresFrom = 1;
  await steps.start(context);

  const again = await steps.start(context);

  assert.deepEqual(again.valuesLeft.map(({ field, left }) => [field, left]), [['Status', 5]]);
  assert.deepEqual(Object.keys(heldNow('Status')).length, 5);

  apiBack();
  await steps.start(context);

  assert.deepEqual(valuesNow('Status'), STATUSES);
});

test('TC-ready-for-test-status-08 a card given a value during the cut keeps it, and a card gone from the board is dropped', async () => {
  await arrange('Status');
  github.refuseRestoresFrom = 3;
  await steps.start(context);
  github.board.set(3, 'Done');
  github.board.delete(4);
  github.agents.delete(4);

  apiBack();
  const finished = await steps.start(context);

  assert.deepEqual(Object.fromEntries(github.board), { 1: 'Todo', 2: 'In review', 3: 'Done', 5: 'Blocked' });
  assert.equal(finished.valuesLeft, undefined);
  assert.equal(existsSync(heldFile(context.root, 'Status')), false);
});

test('TC-ready-for-test-status-08 next reads the rows copies while values wait, so a card with no status is not offered as todo', async () => {
  await arrange('Status', [{ issue: 3, title: 'In test', status: 'test' }]);
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack();
  github.writesRefused = true;

  const lists = await steps.next(context);

  assert.deepEqual(lists.valuesLeft.map(({ left }) => left), [5]);
  assert.equal(github.board.get(3), '');
  assert.deepEqual(lists.todo, []);
  assert.deepEqual(lists.inFlight.map((row) => [row.issue, row.status]), [[3, 'In test']]);
  assert.match(lists.warning, /the restore puts it back/);
});

test('TC-ready-for-test-status-08 writes refused before the rewrite leave the field and every value as they were, with no file', async () => {
  await arrange('Status');
  github.writesRefused = true;

  const result = await steps.start(context);

  assert.deepEqual(github.rewrites, []);
  assert.deepEqual(valuesNow('Status'), STATUSES);
  assert.equal(result.valuesLeft, undefined);
  assert.equal(existsSync(heldFile(context.root, 'Status')), false);
  assert.ok(result.warnings.some((warning) => warning.startsWith('The project board is not writable')));
});

test('TC-ready-for-test-status-08 too little of the GraphQL limit leaves the field and every value as they were and names the reset', async () => {
  await arrange('Status');
  github.rateLimit = { remaining: 3, resetAt: '2026-11-05T12:00:00Z' };

  const result = await steps.start(context);

  assert.deepEqual(github.rewrites, []);
  assert.deepEqual(valuesNow('Status'), STATUSES);
  assert.equal(existsSync(heldFile(context.root, 'Status')), false);
  assert.ok(result.warnings.some((warning) => warning.includes('Status is left as it is') && warning.includes('2026-11-05T12:00:00Z')));
});

test('TC-ready-for-test-status-08 a rewrite the API refuses keeps the file until the next start finds the values in place and rewrites', async () => {
  await arrange('Status');
  github.rewriteRefused = true;

  const cut = await steps.start(context);

  assert.deepEqual(cut.valuesLeft.map(({ left }) => left), [5]);
  assert.deepEqual(github.rewrites, []);

  github.rewriteRefused = false;
  const finished = await steps.start(context);

  assert.equal(github.rewrites.length, 1);
  assert.deepEqual(valuesNow('Status'), STATUSES);
  assert.equal(finished.valuesLeft, undefined);
  assert.equal(existsSync(heldFile(context.root, 'Status')), false);
});

test('TC-ready-for-test-status-08 a value whose option is gone from the field stays on disk and is named, and the other cards get theirs', async () => {
  await arrange('Status');
  github.refuseRestoresFrom = 1;
  await steps.start(context);
  apiBack();
  github.options.status = github.options.status.filter((name) => name !== 'Blocked');

  const result = await steps.start(context);

  assert.deepEqual(heldNow('Status'), { 'ITEM-5': 'Blocked' });
  assert.deepEqual(result.valuesLeft.map(({ left }) => left), [1]);
  assert.ok(result.warnings.some((warning) => warning.includes('an option these values name is gone')));
  assert.equal(github.board.get(4), 'Done');
  assert.equal(github.board.get(5), '');
});
