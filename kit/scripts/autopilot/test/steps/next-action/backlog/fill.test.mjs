import { inProgress, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const inBacklog = (number, parts) => ({ ...task(number, parts), status: 'Backlog' });
const numbers = (rows) => rows.map(({ issue }) => issue);
const OFF = { flow: { review: false, next: false } };

test('TC-next-action-09 with only an on-hold Todo row it waits for the owner and backlog lists the first Backlog row with begin', async () => {
  const issues = { 8001: task(8001, {}, ['on-hold']), 8002: inBacklog(8002) };
  const { result, actions } = await runNext({ issues });
  assert.deepEqual(actions[8001], { name: 'wait', by: 'owner', reason: "the owner's label on-hold is on it" });
  assert.deepEqual(numbers(result.backlog), [8002]);
  assert.deepEqual([actions[8002].name, actions[8002].by], ['begin', 'core']);

  const off = (await runNext({ issues, ...OFF })).result;
  assert.deepEqual([numbers(off.todo), numbers(off.backlog)], [[8001], []]);
  assert.equal([...off.todo, ...off.backlog].some((row) => 'action' in row), false);
});

test('backlog is filled when the Todo rows only wait or go to the Lead, though a mark would let one start', async () => {
  const lead = await runNext({ issues: { 8001: task(8001, { role: 'design' }), 8002: inBacklog(8002) } });
  const wait = await runNext({ issues: { 8001: task(8001, { files: ['pubspec.yaml'] }), 8002: inBacklog(8002), 8010: inProgress(8010, { files: ['pubspec.yaml'] }) } });
  assert.deepEqual([numbers(lead.result.backlog), numbers(wait.result.backlog)], [[8002], [8002]]);
});

test('backlog stays empty when a row begins or is designed, and when no place is free', async () => {
  const backlogBeside = async (issues, more) => numbers((await runNext({ issues: { ...issues, 8002: inBacklog(8002) }, ...more })).result.backlog);
  assert.deepEqual(await backlogBeside({ 8001: task(8001) }), []);
  assert.deepEqual(await backlogBeside({ 8009: task(8009, {}, ['reopened']) }), []);
  assert.deepEqual(await backlogBeside({ 8001: task(8001, { cases: null, files: ['app/x/'] }) }), []);
  assert.deepEqual(await backlogBeside({ 8010: inProgress(8010) }, { atOnce: 1 }), []);
  assert.deepEqual(await backlogBeside({ 8010: inProgress(8010) }, { atOnce: 1, ...OFF }), [8002]);
});

test('an on-hold row takes none of the five places todo shows, and one of them with flow.next off', async () => {
  const rows = [8001, 8002, 8003, 8004, 8005, 8006, 8007].map((number) => [number, task(number, {}, number === 8001 ? ['on-hold'] : [])]);
  const issues = Object.fromEntries(rows);
  assert.deepEqual(numbers((await runNext({ issues })).result.todo), [8001, 8002, 8003, 8004, 8005, 8006]);
  assert.deepEqual(numbers((await runNext({ issues, ...OFF })).result.todo), [8001, 8002, 8003, 8004, 8005]);
});
