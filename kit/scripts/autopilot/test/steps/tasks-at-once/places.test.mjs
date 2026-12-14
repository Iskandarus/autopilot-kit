import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { arrange, row } from './support.mjs';

const BOARD = [row(7001, 'progress'), row(7002, 'review'), row(7003, 'todo'), row(7004, 'owner'), row(7005, 'blocked'), row(7006, 'test', [], 'CLOSED')];

let service;

afterEach(() => service.close());

async function arranged(rows = BOARD, options = {}) {
  const made = await arrange(rows, options);
  ({ service } = made);
  return made;
}

test('TC-tasks-at-once-05 start prints tasksAtOnce and leaves project as it was', async () => {
  const { context } = await arranged();

  const started = await steps.start(context);

  assert.deepEqual(started.tasksAtOnce, { atOnce: 3, source: 'configuration' });
  assert.deepEqual(Object.keys(started.project), ['roles', 'testers', 'securityPaths', 'secretFiles']);
});

test('TC-tasks-at-once-05 next counts the open cards of the four columns and leaves the lists as they are', async () => {
  const { context } = await arranged();

  const next = await steps.next(context);

  assert.deepEqual(next.places, { atOnce: 3, source: 'configuration', held: 2, free: 1 });
  assert.deepEqual(next.todo.map(({ issue }) => issue), [7003]);
  assert.deepEqual(next.removed.map(({ issue }) => issue), [7006]);
});

test('TC-tasks-at-once-05 with four open cards in work the free places are 0 and never negative', async () => {
  const { context } = await arranged([row(7001, 'progress'), row(7002, 'review'), row(7003, 'readytest'), row(7004, 'test')]);

  const next = await steps.next(context);

  assert.deepEqual(next.places, { atOnce: 3, source: 'configuration', held: 4, free: 0 });
});

test('TC-tasks-at-once-05 a state file that cannot be read gives the configured number and a warning', async () => {
  const folder = mainFolder();
  const { context } = await arranged(BOARD, { folder });
  mkdirSync(join(context.stateDir, 'service.json'), { recursive: true });

  const next = await steps.next(context);

  assert.equal(next.places.atOnce, 3);
  assert.equal(next.places.source, 'configuration');
  assert.match(next.warning, /The set number of tasks at once could not be read, so the configured 3 is used\./);
});

test('TC-tasks-at-once-05 a next that cannot read the issues has no places', async () => {
  const { context } = await arranged(BOARD, { github: { issues: { 7001: { state: 'OPEN', labels: [], missing: true } }, failing: ['gh api repos/{owner}/{repo}/issues/7001'] } });

  const next = await steps.next(context);

  assert.equal(next.ok, false);
  assert.equal(Object.hasOwn(next, 'places'), false);
});
