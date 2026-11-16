import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { eventsOf, headOf } from '../testing/support.mjs';
import { arrangeWorld, casesBody, useBrowserConfig } from './support.mjs';

const ISSUE = 7801;
const BROWSER_CASES = casesBody('unit', 'device-browser');
const REPORT = 'Browser: the list does not scroll (TC-demo-03).';
const WITH_BROWSER = ['Desktop', 'Mobile', 'Both', 'Browser'];

let world;
let service;

afterEach(async () => {
  await world?.close();
  await service?.close();
  useConfig(null);
  world = null;
  service = null;
});

async function startBoard(options) {
  useBrowserConfig();
  service = await fakeService();
  const github = fakeGitHub(options);
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { github, context };
}

test('TC-kit-browser-tester-04 start creates Test on with the Browser option and offers the qa-browser agent, and a second start adds nothing', async () => {
  const { github, context } = await startBoard({ board: { 1: 'Todo' }, testOnField: false });

  await steps.start(context);
  await steps.start(context);

  assert.deepEqual(github.options.testOn, WITH_BROWSER);
  assert.ok(github.options.agent.includes('qa-browser'));
});

test('TC-kit-browser-tester-04 start adds the Browser option to an existing Test on field once and keeps the card values', async () => {
  const { github, context } = await startBoard({ board: { 1: 'Todo' }, testOn: { 1: 'Mobile' } });

  const first = await steps.start(context);
  const second = await steps.start(context);

  assert.deepEqual(github.options.testOn, WITH_BROWSER);
  assert.equal(github.rewrites.filter(({ field }) => field === 'Test on').length, 1);
  assert.ok(first.warnings.includes('Added options of the project field Test on: Browser.'));
  assert.deepEqual(second.warnings.filter((warning) => warning.includes('Test on')), []);
  assert.equal(github.testOn.get(1), 'Mobile');
});

test('TC-kit-browser-tester-04 a card with a device-browser case is queued for the Browser, taken by the browser tester and sent to review on a pass', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'In progress' }, bodies: { [ISSUE]: BROWSER_CASES } });
  const { repos, github, context } = world;

  const queued = await steps.status(context, [String(ISSUE), 'readytest']);

  assert.equal(queued.ok, true);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
  assert.equal(github.testOn.get(ISSUE), 'Browser');
  assert.deepEqual(eventsOf(repos).filter((event) => event.event === 'test_queue').map(({ issue, needs }) => ({ issue, needs })), [{ issue: ISSUE, needs: ['browser'] }]);

  const taken = await steps['test-take'](context, ['browser']);

  assert.deepEqual(taken, { ok: true, issue: ISSUE, head: headOf(repos, ISSUE) });
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(github.agents.get(ISSUE), 'qa-browser');
  assert.equal(eventsOf(repos).findLast((event) => event.event === 'test_take').group, 'browser');

  const finished = await steps['test-done'](context, ['browser', String(ISSUE), 'pass']);

  assert.equal(finished.ok, true);
  assert.equal(github.board.get(ISSUE), 'In review');
  assert.equal(github.agents.get(ISSUE), 'flutter');
  assert.equal(github.testOn.has(ISSUE), false);
  const qa = eventsOf(repos).filter((event) => event.event === 'qa');
  assert.deepEqual(qa.map(({ group, result }) => ({ group, result })), [{ group: 'browser', result: 'pass' }]);
});

test('TC-kit-browser-tester-04 a browser fail answers failed browser and reopen sets Test on back to Browser', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'In progress' }, bodies: { [ISSUE]: BROWSER_CASES } });
  const { repos, github, context } = world;
  await steps.status(context, [String(ISSUE), 'readytest']);
  await steps['test-take'](context, ['browser']);

  const failed = await steps['test-done'](context, ['browser', String(ISSUE), 'fail']);

  assert.equal(failed.ok, true);
  assert.deepEqual(failed.failed, ['browser']);
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(eventsOf(repos).findLast((event) => event.event === 'qa').result, 'fail');

  const reopened = await steps.reopen(context, [String(ISSUE), REPORT]);

  assert.equal(reopened.ok, true);
  assert.equal(github.testOn.get(ISSUE), 'Browser');
  assert.equal(github.board.get(ISSUE), 'Todo');
});
