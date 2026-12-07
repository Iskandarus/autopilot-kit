process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { clockAt, sandboxRun, startedRun } from '../journal/support.mjs';

let run;

afterEach(() => run.close());

const fileOf = (role) => join(run.folder, 'decisions', `${role}.md`);
const read = (role) => (existsSync(fileOf(role)) ? readFileSync(fileOf(role), 'utf8') : '');
const entries = (count) => Array.from({ length: count }, (_, index) => `- entry ${index + 1}\n`).join('');
const ROLES = ['common', 'lead', 'qa', 'design', 'app'];

test('TC-decisions-per-role-01 decide writes the entry into each named file and into common.md when no role is named', async () => {
  run = await startedRun();
  const before = ROLES.map(read);

  const named = await steps.decide(run.context, ['Never run integration_test on the emulator', '--for', 'qa,app']);

  assert.equal(named.ok, true);
  assert.deepEqual(named.paths, [fileOf('qa'), fileOf('app')]);
  assert.equal(read('qa'), '- Never run integration_test on the emulator\n');
  assert.equal(read('app'), '- Never run integration_test on the emulator\n');
  assert.deepEqual(['common', 'lead', 'design'].map(read), [before[0], before[1], before[3]]);

  const plain = await steps.decide(run.context, ['x']);

  assert.equal(plain.ok, true);
  assert.deepEqual(plain.paths, [fileOf('common')]);
  assert.equal(read('common'), '- x\n');
});

test('TC-decisions-per-role-02 a decide over several files is all or nothing, makes room in a full file by archiving, and refuses an unknown role', async () => {
  run = await startedRun();
  writeFileSync(fileOf('qa'), entries(40));
  writeFileSync(fileOf('app'), '- only\n');
  const files = () => ROLES.map(read);
  const before = files();

  const unknown = await steps.decide(run.context, ['text', '--for', 'qa,nobody']);
  assert.equal(unknown.ok, false);
  for (const role of ROLES) assert.match(unknown.reason, new RegExp(role));
  assert.deepEqual(files(), before);

  const huge = await steps.decide(run.context, ['z'.repeat(5 * 1024), '--for', 'design,qa,app']);
  assert.equal(huge.ok, false);
  assert.equal(existsSync(fileOf('design')), false);
  assert.deepEqual(files(), before);

  const full = await steps.decide(run.context, ['new', '--for', 'qa,app']);
  assert.equal(full.ok, true);
  assert.deepEqual(full.archived.map(({ role, entries: moved }) => ({ role, moved })), [{ role: 'qa', moved: ['entry 1'] }]);
  assert.equal(read('app'), '- only\n- new\n');
});

test('TC-decisions-per-role-02 each file takes the 40th entry and the 4096th byte, and archives the oldest for one more', async () => {
  run = await startedRun();
  writeFileSync(fileOf('qa'), entries(39));
  assert.equal((await steps.decide(run.context, ['40th', '--for', 'qa'])).ok, true);
  const forty1 = await steps.decide(run.context, ['41st', '--for', 'qa']);
  assert.equal(forty1.ok, true);
  assert.deepEqual(forty1.archived[0].entries, ['entry 1']);

  const room = 4096 - Buffer.byteLength('- first\n') - Buffer.byteLength('- \n');
  writeFileSync(fileOf('design'), '- first\n');
  assert.equal((await steps.decide(run.context, ['y'.repeat(room), '--for', 'design'])).ok, true);
  assert.equal(Buffer.byteLength(read('design')), 4096);
  writeFileSync(fileOf('design'), '- first\n');
  const over = await steps.decide(run.context, ['y'.repeat(room + 1), '--for', 'design']);
  assert.deepEqual(over.archived[0].entries, ['first']);
});

test('TC-decisions-per-role-03 start lists the files the Lead reads, both exist, and a second start leaves them byte for byte', async () => {
  run = await sandboxRun();
  clockAt('2026-10-20T09:00:00.000Z');

  const first = await steps.start(run.context);
  await steps.decide(run.context, ['kept', '--for', 'lead']);
  const lead = readFileSync(fileOf('lead'), 'utf8');
  const second = await steps.start(run.context);

  assert.deepEqual(first.decisions, [fileOf('common'), fileOf('lead')]);
  assert.deepEqual(first.decisions.map(existsSync), [true, true]);
  assert.deepEqual(second.decisions, first.decisions);
  assert.equal(readFileSync(fileOf('lead'), 'utf8'), lead);
  assert.equal(readFileSync(fileOf('common'), 'utf8'), '');
});
function oldFile() {
  const body = Array.from({ length: 23 }, (_, index) => `- entry ${index + 1}\n  second line ${index + 1}\n`).join('');
  const last = '- last entry\n';
  return body + last + `  ${'p'.repeat(4084 - Buffer.byteLength(body + last) - 3)}\n`;
}

test('TC-decisions-per-role-05 start moves an old decisions.md into common.md once, with nothing lost', async () => {
  run = await sandboxRun();
  clockAt('2026-10-20T09:00:00.000Z');
  mkdirSync(run.folder, { recursive: true });
  const old = oldFile();
  assert.equal(Buffer.byteLength(old), 4084);
  writeFileSync(join(run.folder, 'decisions.md'), old);

  const first = await steps.start(run.context);
  const second = await steps.start(run.context);

  assert.equal(readFileSync(fileOf('common'), 'utf8'), old);
  assert.equal(existsSync(join(run.folder, 'decisions.md')), false);
  assert.match(first.decisionsNote, /moved/);
  assert.equal('decisionsNote' in second, false);
  assert.equal(readFileSync(fileOf('common'), 'utf8'), old);
});

test('TC-decisions-per-role-05 start moves an old decisions.md into an empty common.md byte for byte and removes the old file', async () => {
  run = await sandboxRun();
  clockAt('2026-10-20T09:00:00.000Z');
  mkdirSync(join(run.folder, 'decisions'), { recursive: true });
  writeFileSync(fileOf('common'), '');
  const old = oldFile();
  writeFileSync(join(run.folder, 'decisions.md'), old);

  await steps.start(run.context);

  assert.equal(readFileSync(fileOf('common'), 'utf8'), old);
  assert.equal(existsSync(join(run.folder, 'decisions.md')), false);
});

test('TC-decisions-per-role-05 start leaves an old decisions.md as it is when common.md already has content, and says so', async () => {
  run = await sandboxRun();
  clockAt('2026-10-20T09:00:00.000Z');
  mkdirSync(join(run.folder, 'decisions'), { recursive: true });
  writeFileSync(fileOf('common'), '- kept\n');
  writeFileSync(join(run.folder, 'decisions.md'), '- old\n');

  const started = await steps.start(run.context);

  assert.equal(readFileSync(fileOf('common'), 'utf8'), '- kept\n');
  assert.equal(readFileSync(join(run.folder, 'decisions.md'), 'utf8'), '- old\n');
  assert.match(started.decisionsNote, /left as it is/);
});
