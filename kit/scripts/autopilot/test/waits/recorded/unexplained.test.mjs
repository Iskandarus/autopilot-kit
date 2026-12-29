import { setup } from '../../steps/unplaced/support.mjs';
import { project, waiting } from '../next/support.mjs';
import { CLOSED_OTHERWISE, leftHere, linkOf, nameless, outside } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';

let service = null;

afterEach(async () => {
  await service?.close();
  service = null;
});

async function missingWith(blocker) {
  const fixture = await setup({ rows: [48], board: { 48: 'Todo', 49: 'Todo' }, blockers: { 49: [blocker] } });
  service = fixture.service;
  const { missing, warnings } = await steps.unplaced(fixture.context);
  assert.deepEqual(leftHere(fixture.github), []);
  return { entry: missing.find(({ issue }) => issue === 49), warnings };
}

test('TC-outside-blockers-named-06 a Blocked card that an open issue elsewhere blocks is explained, one whose blocker there is closed is not', async () => {
  const closed = ['completed', ...CLOSED_OTHERWISE.map(({ reason }) => reason)];
  const cards = Object.fromEntries([21, ...closed.map((reason, index) => 22 + index)].map((number) => [number, waiting([])]));
  const { github, start } = await project({ issues: cards, blockers: { 21: [outside(30)], ...Object.fromEntries(closed.map((reason, index) => [22 + index, [outside(30, 'closed', reason)]])) } });

  const { blockedWithoutBlocker, blockedNotRead } = await start();

  assert.deepEqual(blockedWithoutBlocker.map(({ number }) => number).sort(), [22, 23, 24, 25]);
  assert.equal(blockedNotRead, undefined);
  assert.deepEqual(leftHere(github), []);
});

test('TC-outside-blockers-named-06 an issue missing from the roadmap names its blocker elsewhere by the link', async () => {
  const { entry, warnings } = await missingWith(outside(30));

  assert.deepEqual([entry.blockedBy, entry.waitsFor], [[], [{ link: linkOf(30), state: 'open' }]]);
  assert.deepEqual(warnings, []);
});

test('an issue missing from the roadmap whose blocker elsewhere is completed has no waitsFor', async () => {
  const { entry } = await missingWith(outside(30, 'closed', 'completed'));

  assert.deepEqual(entry.blockedBy, []);
  assert.equal('waitsFor' in entry, false);
});

test('a blocker that names no repository is told as one that could not be read by unplaced and start', async () => {
  const { entry, warnings } = await missingWith(nameless(30));
  assert.equal(entry.blockedBy, null);
  assert.deepEqual(warnings, ['dependencies of issue 49 not readable']);

  const { start } = await project({ issues: { 21: waiting([]) }, blockers: { 21: [nameless(30)] } });
  const answer = await start();
  assert.equal(answer.blockedNotRead, 'The blockers of issue 21 are not readable.');
  assert.equal('blockedWithoutBlocker' in answer, false);
});
