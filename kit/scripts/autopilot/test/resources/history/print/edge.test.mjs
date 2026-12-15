import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, folderWith, place, run } from './support.mjs';

const lines = () => [
  place('cpu|old', '2026-12-14T08:00:00.000Z', 'joined', { what: 'an older place' }),
  place('cpu|old', '2026-12-14T08:00:00.000Z', 'admitted', { what: 'an older place' }),
  place('cpu|old', '2026-12-14T08:20:00.000Z', 'ended', { what: 'an older place', outcome: 'done' }),
  { at: '2026-12-14T08:00:00.000Z', event: 'start', key: 'cpu|lead-test|x|1|', resource: 'cpu', holder: 'lead-test' },
  { at: '2026-12-14T08:10:00.000Z', event: 'change', key: 'cpu|lead-test|x|1|', resource: 'cpu', holder: 'lead-test' },
  { at: '2026-12-14T08:20:00.000Z', event: 'end', key: 'cpu|lead-test|x|1|', resource: 'cpu', holder: 'lead-test' },
  { at: '2026-12-14T08:20:00.000Z', event: 'note', key: 'cpu|lead-test|x|1|', note: 'a note' },
  { at: '2026-12-14T08:20:00.000Z', event: 'watch', pid: 5 },
  run('run|free', '2026-12-14T09:00:00.000Z', 'started', { kind: 'run: node a.mjs' }),
  run('run|free', '2026-12-14T09:01:00.000Z', 'finished', { kind: 'run: node a.mjs', result: 'failed', exitCode: 1, ms: 60000 }),
  place('cpu|dead', '2026-12-14T10:00:00.000Z', 'joined'),
  place('cpu|dead', '2026-12-14T10:00:00.000Z', 'admitted'),
  run('run|dead', '2026-12-14T10:00:00.000Z', 'started', { kind: 'run: node b.mjs', resource: 'cpu', place: 'cpu|dead' }),
  place('cpu|dead', '2026-12-14T10:30:00.000Z', 'ended', { outcome: 'stale' }),
  run('run|five', '2026-07-10T10:00:00.000Z', 'started', { kind: 'run: node c.mjs' }),
  run('run|five', '2026-07-10T10:01:00.000Z', 'finished', { kind: 'run: node c.mjs', result: 'passed', ms: 60000 }),
];

const objects = async (dir, ...argv) => JSON.parse((await cli(dir, ['history', '--json', ...argv])).out);

test('TC-history-command-02 the older place, the run with no place and the run with no end are three objects and no watcher line makes one', async () => {
  const rows = await objects(folderWith(lines()));

  assert.equal(rows.length, 3);
  const [older, free, dead] = rows;
  assert.deepEqual([older.what, older.outcome, older.resource, older.ms], ['an older place', 'done', 'cpu', 20 * 60 * 1000]);
  assert.deepEqual([free.resource, free.result, free.kind], [null, 'failed', 'run: node a.mjs']);
  assert.deepEqual([dead.result, dead.to, dead.resource, dead.outcome], [null, null, 'cpu', 'stale']);
});

test('TC-history-command-02 a run with no end shows now while its place holds and no end after it', async () => {
  const held = lines().filter((one) => !(one.key === 'cpu|dead' && one.event === 'ended'));

  const holds = (await cli(folderWith(held), ['history'])).out.split('\n');
  const ended = (await cli(folderWith(lines()), ['history'])).out.split('\n');

  assert.match(holds[2], / -> now /);
  assert.match(ended[2], / -> no end /);
});

test('TC-history-command-02 --all adds the run of five months ago that the default window leaves out', async () => {
  const dir = folderWith(lines());

  assert.equal((await objects(dir)).some((row) => row.key === 'run|five'), false);
  assert.deepEqual((await objects(dir, '--all')).map((row) => row.key).at(0), 'run|five');
  assert.equal((await objects(dir, '--all')).length, 4);
});
