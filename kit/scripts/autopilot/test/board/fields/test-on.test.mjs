import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 7601;
const OLD_STATUSES = ['Backlog', 'Todo', 'In progress', 'In review', 'In test', 'Waiting for owner', 'Blocked', 'Done', 'Cancelled'];

let service;
let github;
let context;

async function arrange(options, rows = []) {
  service = await fakeService({ rows });
  github = fakeGitHub(options);
  context = { ...mainFolder(), service: service.client() };
}

afterEach(() => service.close());

test('TC-ready-for-test-status-06 start adds Test on, and a step sets it, reads it back and clears it', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' }, testOnField: false });

  const started = await steps.start(context);

  assert.deepEqual(github.options.testOn, ['Desktop', 'Mobile', 'Both']);
  assert.equal(github.testOnField, true);
  assert.equal(started.warnings.filter((warning) => warning.startsWith('Added the project field Test on: turn it on in the Fields menu')).length, 1);

  assert.deepEqual(await steps['test-on'](context, [String(ISSUE)]), { ok: true, testOn: null });
  assert.deepEqual(await steps['test-on'](context, [String(ISSUE), 'Mobile']), { ok: true, testOn: 'Mobile' });
  assert.equal(github.testOn.get(ISSUE), 'Mobile');
  assert.deepEqual(await steps['test-on'](context, [String(ISSUE)]), { ok: true, testOn: 'Mobile' });
  assert.deepEqual(await steps['test-on'](context, [String(ISSUE), 'none']), { ok: true, testOn: null });
  assert.equal(github.testOn.has(ISSUE), false);
  assert.deepEqual(await steps['test-on'](context, [String(ISSUE)]), { ok: true, testOn: null });
});

test('TC-ready-for-test-status-06 a second start leaves Test on as it is, and the step that moves a card sets it too', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' } });

  const started = await steps.start(context);
  const moved = await steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Both']);

  assert.deepEqual(started.warnings.filter((warning) => warning.includes('Test on')), []);
  assert.deepEqual(moved.testOn, { ok: true });
  assert.equal(moved.ok, true);
  assert.equal(github.testOn.get(ISSUE), 'Both');
});

for (const [flags, reason] of [[['--test-on', 'Tablet'], /Test on is one of Desktop, Mobile, Both, none/], [['--test'], /--test-on <value>/], [['--test-on'], /--test-on <value>/]]) {
  test(`TC-ready-for-test-status-06 the status step refuses ${flags.join(' ')} before it moves the card`, async () => {
    await arrange({ board: { [ISSUE]: 'Todo' } });

    const result = await steps.status(context, [String(ISSUE), 'readytest', ...flags]);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.equal(github.board.get(ISSUE), 'Todo');
  });
}

test('TC-ready-for-test-status-08 a cut in the Status restore leaves Test on for the next start', async () => {
  await arrange({ board: { 1: 'Todo', 2: 'Done', 3: 'Blocked' }, statusOptions: OLD_STATUSES, testOnField: false });
  github.refuseRestoresFrom = 1;

  await steps.start(context);

  assert.equal(github.testOnField, false);

  github.limitOut = false;
  github.refuseRestoresFrom = null;
  await steps.start(context);

  assert.equal(github.testOnField, true);
  assert.deepEqual(Object.fromEntries(github.board), { 1: 'Todo', 2: 'Done', 3: 'Blocked' });
});

test('TC-ready-for-test-status-07 with the field missing the JSON says Test on was not set and the card still moves', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' }, testOnField: false });

  const result = await steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Mobile']);

  assert.equal(result.ok, true);
  assert.equal(result.testOn.ok, false);
  assert.match(result.testOn.reason, /no Test on field/);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
});

test('TC-ready-for-test-status-07 with the API refusing the JSON says Test on was not set and the card still moves', async () => {
  await arrange({ board: { [ISSUE]: 'Todo' }, restFailures: { [`gh api --method PATCH users/example-owner/projectsV2/1/items/${500000 + ISSUE} --input -`]: [null, null, 'gh: Validation Failed (HTTP 422)'] } });

  const result = await steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Desktop']);

  assert.equal(result.ok, true);
  assert.equal(result.testOn.ok, false);
  assert.match(result.testOn.reason, /PATCH users\/example-owner\/projectsV2\/1\/items\/507601/);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
  assert.equal(github.testOn.has(ISSUE), false);
});

