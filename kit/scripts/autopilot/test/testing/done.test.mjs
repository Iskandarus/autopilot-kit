import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { verdictsOf } from '../../parallel/testing/verdicts.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { at, eventsOf, testerRepos, writeEvents } from './support.mjs';

const ISSUE = 7405;
const REPORTS = 'Desktop: the list does not scroll (TC-demo-03). Mobile: the picker crashes (TC-demo-04).';

let repos;
let service;
let github;
let context;

async function arrange() {
  repos = testerRepos([ISSUE]);
  writeEvents(repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop', 'mobile'] });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Failures', status: 'readytest' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Both' } });
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: connect({ url: service.url, token: service.token }) };
}

afterEach(async () => {
  await service?.close();
});

const take = (group) => steps['test-take'](context, [group]);
const done = (group, result) => steps['test-done'](context, [group, String(ISSUE), result]);
const ofEvent = (name) => eventsOf(repos).filter((event) => event.event === name);

test('TC-testers-take-tasks-05 a fail with the other tester on the card waits for it, and the two failures reach the author in one round', async () => {
  await arrange();
  await take('desktop');
  await take('mobile');

  const first = await done('desktop', 'fail');

  assert.equal(first.ok, true);
  assert.equal(first.waitFor, 'mobile');
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(github.agents.get(ISSUE), 'qa-mobile');

  const second = await done('mobile', 'fail');

  assert.equal(second.ok, true);
  assert.deepEqual(second.failed, ['desktop', 'mobile']);
  assert.equal(second.waitFor, undefined);

  const reopened = await steps.reopen(context, [String(ISSUE), REPORTS]);

  assert.equal(reopened.ok, true);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.ok(github.issues[ISSUE].labels.includes('reopened'));
  assert.equal(github.comments.filter((posted) => posted.issue === ISSUE && posted.text.includes(REPORTS)).length, 1);
  assert.deepEqual(ofEvent('round').map(({ issue, kind }) => ({ issue, kind })), [{ issue: ISSUE, kind: 'qa' }]);
  assert.equal(ofEvent('reopen').length, 1);
  assert.equal(github.agents.has(ISSUE), false);
  assert.equal(github.testOn.get(ISSUE), 'Both');
  assert.deepEqual(verdictsOf(context.root, ISSUE), { passed: [], failed: [] });
});

test('TC-testers-take-tasks-05 reopen waits while the other tester is still on the card', async () => {
  await arrange();
  await take('desktop');
  await take('mobile');
  await done('desktop', 'fail');

  const early = await steps.reopen(context, [String(ISSUE), REPORTS]);

  assert.equal(early.ok, false);
  assert.equal(early.waitFor, 'mobile');
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.deepEqual(ofEvent('reopen'), []);
  assert.deepEqual(github.comments, []);
});

test('TC-testers-take-tasks-05 test-done from a group not on the card is refused and changes nothing', async () => {
  await arrange();
  await take('desktop');

  const refused = await done('mobile', 'fail');

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /mobile/);
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(github.agents.get(ISSUE), 'qa-desktop');
  assert.equal(github.testOn.get(ISSUE), 'Both');
  assert.deepEqual(ofEvent('qa'), []);
});

test('TC-testers-take-tasks-05 test-done on a card not In test is refused and changes nothing', async () => {
  await arrange();

  const refused = await done('desktop', 'pass');

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /In test/);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
  assert.equal(github.agents.has(ISSUE), false);
  assert.equal(github.testOn.get(ISSUE), 'Both');
  assert.deepEqual(ofEvent('qa'), []);
});
