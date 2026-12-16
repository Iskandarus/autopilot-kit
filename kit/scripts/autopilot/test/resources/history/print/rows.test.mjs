import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, folderWith, place, run } from './support.mjs';

const lines = () => [
  place('cpu|a', '2026-12-14T09:04:20.000Z', 'joined'),
  place('cpu|a', '2026-12-14T09:05:00.000Z', 'admitted'),
  run('run|1', '2026-12-14T09:05:00.000Z', 'started', { kind: 'run: pytest -q', resource: 'cpu', place: 'cpu|a' }),
  run('run|1', '2026-12-14T09:09:20.000Z', 'finished', { kind: 'run: pytest -q', resource: 'cpu', place: 'cpu|a', result: 'passed', exitCode: 0, ms: 260000 }),
  place('cpu|a', '2026-12-14T09:09:20.000Z', 'ended', { outcome: 'done' }),
  place('cpu|b', '2026-12-14T10:00:00.000Z', 'joined', { exclusive: false, short: true, holder: 'other-holder', project: 'other' }),
  place('cpu|b', '2026-12-14T10:00:00.000Z', 'admitted', { exclusive: false, short: true, holder: 'other-holder', project: 'other' }),
  run('run|2', '2026-12-14T10:00:00.000Z', 'started', { kind: 'run: node --test kit/a/*', resource: 'cpu', place: 'cpu|b', holder: 'other-holder', project: 'other' }),
  run('run|2', '2026-12-14T10:03:30.000Z', 'finished', { kind: 'run: node --test kit/a/*', resource: 'cpu', place: 'cpu|b', holder: 'other-holder', project: 'other', result: 'overLimit', ms: 180000, short: true }),
  place('cpu|b', '2026-12-14T10:03:30.000Z', 'ended', { outcome: 'failed' }),
  run('run|3', '2026-12-14T10:30:00.000Z', 'started', { kind: 'node --test', resource: 'cloud:aws', holder: 'cloud-holder', project: 'kit' }),
  run('run|3', '2026-12-14T10:33:14.600Z', 'finished', { kind: 'node --test', resource: 'cloud:aws', holder: 'cloud-holder', project: 'kit', result: 'passed', ms: 194600, capacity: 'FARGATE_SPOT', containerMs: 194600 }),
];

test('TC-history-command-01 three runs print as three rows in the order of their start, each with its own columns', async () => {
  const { code, out, err } = await cli(folderWith(lines()), ['history']);

  assert.equal(code, 0, err);
  const rows = out.split('\n');
  assert.equal(rows.length, 3);
  assert.match(rows[0], /^\d\d-\d\d \d\d:\d\d:\d\d -> \d\d-\d\d \d\d:\d\d:\d\d {2}4m20s {2}waited 0m40s {2}cpu exclusive {2}lead-test \/ checks \(kit\) {2}run: pytest -q {2}passed$/);
  assert.match(rows[1], / {2}3m00s {2}waited 0m00s {2}cpu short {2}other-holder \/ checks \(other\) {2}run: node --test kit\/a\/\* {2}overLimit \[ended at 3 min\]$/);
  assert.match(rows[2], / {2}3m14s {2}- {2}cloud:aws {2}cloud-holder \/ checks \(kit\) {2}node --test {2}passed \[FARGATE_SPOT, container 3m14s\]$/);
});


test('TC-history-command-01 the filters keep the rows they name, and an empty window prints one line', async () => {
  const dir = folderWith(lines());
  const count = async (...argv) => (await cli(dir, ['history', ...argv])).out.split('\n');

  assert.equal((await count('--resource', 'cpu')).length, 2);
  assert.equal((await count('--kind', 'pytest')).length, 1);
  assert.equal((await count('--project', 'other')).length, 1);
  assert.deepEqual(await count('--project', 'nobody'), ['No run in that window.']);
  assert.deepEqual(await count('--holder', 'nobody'), ['No run in that window.']);
  assert.deepEqual(await count('--hours', '1'), ['No run in that window.']);
  assert.equal((await count('--holder', 'lead')).length, 1);
});

test('a run ended at the limit here prints that limit in minutes as the project set it', async () => {
  const ended = (key, startedAt, endedAt, limitMs) => [
    run(key, startedAt, 'started', { kind: 'run: pytest -q', resource: 'cpu' }),
    run(key, endedAt, 'finished', { kind: 'run: pytest -q', resource: 'cpu', result: 'overLimit', ms: limitMs, limitMs }),
  ];
  const lines = [...ended('run|5', '2026-12-14T10:00:00.000Z', '2026-12-14T10:05:00.000Z', 300000), ...ended('run|6', '2026-12-14T11:00:00.000Z', '2026-12-14T11:00:30.000Z', 30000)];

  const { code, out, err } = await cli(folderWith(lines), ['history']);

  assert.equal(code, 0, err);
  const rows = out.split('\n');
  assert.match(rows[0], / {2}run: pytest -q {2}overLimit \[ended at 5 min\]$/);
  assert.match(rows[1], / {2}run: pytest -q {2}overLimit \[ended at 0\.5 min\]$/);
});
