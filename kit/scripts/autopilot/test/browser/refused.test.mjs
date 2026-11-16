import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { eventsOf } from '../testing/support.mjs';
import { arrangeWorld, casesBody } from './support.mjs';

const ISSUE = 7802;

let world;

afterEach(async () => {
  await world?.close();
});

test('TC-kit-browser-tester-05 the desktop tester finds nothing on a Browser card and the card stays', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Browser' } });
  const { repos, github, context } = world;

  const taken = await steps['test-take'](context, ['desktop']);

  assert.equal(taken.ok, true);
  assert.equal(taken.taken, null);
  assert.equal(github.board.get(ISSUE), 'Ready for test');
  assert.equal(github.testOn.get(ISSUE), 'Browser');
  assert.equal(github.agents.has(ISSUE), false);
  assert.deepEqual(eventsOf(repos).filter((event) => event.event === 'test_take'), []);
});

test('TC-kit-browser-tester-05 a browser verdict on a card whose Agent is qa-desktop is refused and nothing changes', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'In test' }, testOn: { [ISSUE]: 'Browser' }, agents: { [ISSUE]: 'qa-desktop' } });
  const { repos, github, context } = world;

  const refused = await steps['test-done'](context, ['browser', String(ISSUE), 'pass']);

  assert.deepEqual(refused, { ok: false, reason: `No browser tester is on issue ${ISSUE}: its Agent field reads qa-desktop.` });
  assert.equal(github.board.get(ISSUE), 'In test');
  assert.equal(github.agents.get(ISSUE), 'qa-desktop');
  assert.deepEqual(eventsOf(repos).filter((event) => event.event === 'qa'), []);
});

test('TC-kit-browser-tester-05 a card with a browser case and a Windows case is refused at readytest naming both levels', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'In progress' }, bodies: { [ISSUE]: casesBody('device-browser', 'device-windows') } });
  const { repos, github, context } = world;

  const refused = await steps.status(context, [String(ISSUE), 'readytest']);

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /device-browser/);
  assert.match(refused.reason, /device-windows/);
  assert.equal(github.board.get(ISSUE), 'In progress');
  assert.equal(github.testOn.has(ISSUE), false);
  assert.deepEqual(eventsOf(repos).filter((event) => event.event === 'test_queue'), []);
});

test('TC-kit-browser-tester-05 with no browser group the browser tester and the Browser value are refused', async () => {
  world = await arrangeWorld({ issues: [ISSUE], board: { [ISSUE]: 'In progress' }, own: true });
  const { github, context } = world;

  const taken = await steps['test-take'](context, ['browser']);
  const flagged = await steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Browser']);

  assert.deepEqual(taken, { ok: false, reason: 'Name a group: test-take <desktop|mobile>.' });
  assert.equal(flagged.ok, false);
  assert.equal(github.board.get(ISSUE), 'In progress');
  assert.equal(github.testOn.has(ISSUE), false);
});
