import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, folderWith, run } from './support.mjs';

const PAST = { at: '2026-12-14T10:00:00.000Z', event: 'past', kind: 'pytest -q', repo: 'd:/sandbox', project: 'example-sandbox', holder: 'session-a' };

const lines = () => [
  run('run|one', '2026-12-14T09:00:00.000Z', 'started', { kind: 'node --test' }),
  run('run|one', '2026-12-14T09:01:00.000Z', 'finished', { kind: 'node --test', result: 'passed', ms: 60000 }),
  PAST,
];

test('history shows a heavy check started past the queue as a row of its own', async () => {
  const printed = (await cli(folderWith(lines()), ['history'])).out.split('\n');

  assert.equal(printed.length, 2);
  assert.match(printed[1], / -> -  -  -  no place  session-a \(example-sandbox\)  pytest -q  past the queue$/);
});

test('history --json gives the past row its time, holder, project and kind with no place and no end', async () => {
  const rows = JSON.parse((await cli(folderWith(lines()), ['history', '--json'])).out);

  const [past] = rows.filter((row) => row.result === 'past');
  assert.deepEqual(
    { from: past.from, to: past.to, ms: past.ms, resource: past.resource, holder: past.holder, project: past.project, kind: past.kind },
    { from: PAST.at, to: null, ms: null, resource: null, holder: 'session-a', project: 'example-sandbox', kind: 'pytest -q' },
  );
});

test('the filters of history keep or leave out a past row as any other', async () => {
  const dir = folderWith(lines());
  const kinds = async (...argv) => JSON.parse((await cli(dir, ['history', '--json', ...argv])).out).map((row) => row.kind);

  assert.deepEqual(await kinds('--kind', 'pytest'), ['pytest -q']);
  assert.deepEqual(await kinds('--holder', 'session-a'), ['pytest -q']);
  assert.deepEqual(await kinds('--resource', 'cpu'), []);
});
