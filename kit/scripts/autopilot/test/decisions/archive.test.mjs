process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, mock, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { clockAt, startedRun } from '../journal/support.mjs';

let run;

afterEach(() => run.close());

const fileOf = (role) => join(run.folder, 'decisions', `${role}.md`);
const archiveOf = (role) => join(run.folder, 'decisions', 'archive', `${role}.md`);
const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const entries = (count) => Array.from({ length: count }, (_, index) => `- entry ${index + 1}\n`).join('');
const ROLES = ['common', 'lead', 'qa', 'design', 'app'];

test('TC-decisions-archive-01 decide on a full file moves the oldest entries to the archive and adds the new one', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  writeFileSync(fileOf('common'), entries(40));

  const moved = await steps.decide(run.context, ['new']);

  assert.equal(moved.ok, true);
  assert.deepEqual(moved.archived, [{ role: 'common', path: archiveOf('common'), entries: ['entry 1'] }]);
  assert.deepEqual(moved.files, [{ role: 'common', entries: 40, bytes: 427 }]);
  assert.equal(read(fileOf('common')), `${entries(40).replace('- entry 1\n', '')}- new\n`);
  assert.equal(read(archiveOf('common')), '## Moved 2026-12-07\n- entry 1\n');

  writeFileSync(fileOf('qa'), `- ${'a'.repeat(1997)}\n- ${'b'.repeat(997)}\n- ${'c'.repeat(997)}\n`);
  assert.equal(Buffer.byteLength(read(fileOf('qa'))), 4000);
  const entry = 'n'.repeat(197);

  const bySize = await steps.decide(run.context, [entry, '--for', 'app,qa']);

  assert.equal(bySize.ok, true);
  assert.deepEqual(bySize.archived, [{ role: 'qa', path: archiveOf('qa'), entries: ['a'.repeat(100)] }]);
  assert.equal(read(fileOf('qa')), `- ${'b'.repeat(997)}\n- ${'c'.repeat(997)}\n- ${entry}\n`);
  assert.equal(Buffer.byteLength(read(fileOf('qa'))), 2200);
  assert.equal(read(fileOf('app')), `- ${entry}\n`);
  assert.equal(existsSync(archiveOf('app')), false);
  assert.equal(read(archiveOf('qa')), `## Moved 2026-12-07\n- ${'a'.repeat(1997)}\n`);

  const kept = [...read(fileOf('common')).split('\n'), ...read(archiveOf('common')).split('\n')];
  for (let index = 1; index <= 40; index += 1) assert.equal(kept.filter((line) => line === `- entry ${index}`).length, 1);
});

test('TC-decisions-archive-02 a file with room archives nothing, and the exact limits move exactly the oldest entry', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  for (const args of [['--for', 'qa'], ['--for', 'qa,app'], []]) {
    const role = args.length === 0 ? 'common' : 'qa';
    writeFileSync(fileOf(role), entries(39));

    const fits = await steps.decide(run.context, ['40th', ...args]);

    assert.equal(fits.ok, true);
    assert.equal('archived' in fits, false);
    assert.equal(existsSync(join(run.folder, 'decisions', 'archive')), false);

    const full = await steps.decide(run.context, ['41st', ...args]);

    assert.deepEqual(full.archived.map(({ entries: moved }) => moved), [['entry 1']]);
    assert.equal(read(fileOf(role)).split('\n').filter((line) => line.startsWith('- ')).length, 40);
    writeFileSync(fileOf('app'), '');
    writeFileSync(fileOf(role), '');
    rmSync(join(run.folder, 'decisions', 'archive'), { recursive: true });
  }

  const room = 4096 - Buffer.byteLength('- first\n') - Buffer.byteLength('- \n');
  writeFileSync(fileOf('design'), '- first\n');
  const exact = await steps.decide(run.context, ['y'.repeat(room), '--for', 'design']);
  assert.equal('archived' in exact, false);
  assert.equal(Buffer.byteLength(read(fileOf('design'))), 4096);

  writeFileSync(fileOf('design'), '- first\n');
  const over = await steps.decide(run.context, ['y'.repeat(room + 1), '--for', 'design']);
  assert.deepEqual(over.archived[0].entries, ['first']);
  assert.equal(read(fileOf('design')), `- ${'y'.repeat(room + 1)}\n`);
});

test('TC-decisions-archive-02 an entry over the limit alone and an unknown role are refused, all or nothing, with nothing archived', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  writeFileSync(fileOf('qa'), entries(40));
  writeFileSync(fileOf('app'), '- only\n');
  const before = ROLES.map((role) => read(fileOf(role)));

  const huge = await steps.decide(run.context, ['x'.repeat(5120), '--for', 'qa,app']);
  const unknown = await steps.decide(run.context, ['text', '--for', 'qa,nobody']);

  assert.equal(huge.ok, false);
  assert.match(huge.reason, /shorten it/);
  assert.equal(unknown.ok, false);
  for (const role of ROLES) assert.match(unknown.reason, new RegExp(role));
  for (const refused of [huge, unknown]) assert.equal('oldest' in refused, false);
  assert.deepEqual(ROLES.map((role) => read(fileOf(role))), before);
  assert.equal(existsSync(join(run.folder, 'decisions', 'archive')), false);
});

test('TC-decisions-archive-03 a second overflow appends after the first and keeps every earlier line', async () => {
  run = await startedRun('2026-12-07T10:00:00.000Z');
  writeFileSync(fileOf('common'), entries(40));
  await steps.decide(run.context, ['new']);
  mock.timers.reset();
  clockAt('2026-12-08T10:00:00.000Z');

  const second = await steps.decide(run.context, ['z'.repeat(3690)]);

  assert.deepEqual(second.archived[0].entries, ['entry 2', 'entry 3', 'entry 4']);
  assert.equal(read(archiveOf('common')), '## Moved 2026-12-07\n- entry 1\n## Moved 2026-12-08\n- entry 2\n- entry 3\n- entry 4\n');
  const active = read(fileOf('common'));
  assert.equal(active.split('\n').filter((line) => line.startsWith('- ')).length, 38);
  assert.equal(Buffer.byteLength(active), 4090);

  const archive = read(archiveOf('common'));
  await steps.start(run.context);

  assert.equal(read(archiveOf('common')), archive);
});
