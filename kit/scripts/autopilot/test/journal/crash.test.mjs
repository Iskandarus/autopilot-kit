process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { rotateJournal } from '../../run/rotate.mjs';
import { merged, startedRun } from './support.mjs';

let run;

afterEach(() => run.close());

const journalWith = (parts) => ['Status: running', '# Autopilot run 2026-10-20 09:00', '', ...parts, ''].join('\n');
const failingRename = () => {
  throw new Error('disk full');
};

test('TC-journal-per-session-02 a crash after the history append and before the journal write leaves the journal whole and the next handoff appends nothing twice', async () => {
  run = await startedRun();
  const before = journalWith(['## Previous session', '', 'P line', '', '## This session', '', 'T line', '']);
  run.write(before);

  assert.throws(() => rotateJournal(run.journal, failingRename), /disk full/);

  assert.equal(run.read(run.journal), before);
  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line\n');

  await run.handoff();

  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line\n');
  assert.match(run.read(run.journal), /## Previous session\n\nT line\n- leftovers: none in the ledger\n\n## This session\n$/);
  assert.ok(!existsSync(`${run.journal}.tmp`));
});

test('TC-journal-per-session-02 a repeated append of the same session body is skipped', async () => {
  run = await startedRun();
  const crashed = journalWith(['## Previous session', '', 'P line', '', '## This session', '', 'T line', '']);
  run.write(crashed);
  assert.throws(() => rotateJournal(run.journal, failingRename));
  assert.throws(() => rotateJournal(run.journal, failingRename));

  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line\n');
});

test('TC-journal-per-session-02 the first handoff of a fresh journal writes no empty session to the history file', async () => {
  run = await startedRun();
  run.write(journalWith(['## Previous session', '', '## This session', '', 'first work', '']));

  await run.handoff();

  assert.ok(!existsSync(run.historyPath));
  assert.match(run.read(run.journal), /## Previous session\n\nfirst work\n- leftovers: none in the ledger\n\n## This session\n$/);
});

test('TC-journal-per-session-03 a task reopened after its merge keeps its State block, and a task merged again later loses it', async () => {
  run = await startedRun();
  const state = ['## State', '', '### 41 Reopened', '- branch: ops/again', '', '### 42 Done', '- branch: ops/done', ''];
  run.write(journalWith([...state, '## Previous session', '', 'P', '', '## This session', '', 'T', '']));
  merged(run.journal, 41);
  merged(run.journal, 42);
  writeFileSync(run.events, `${JSON.stringify({ ts: '2026-10-20T10:00:00.000Z', event: 'reopen', issue: 41 })}\n`, { flag: 'a' });

  await run.handoff();

  assert.ok(run.read(run.journal).includes('### 41 Reopened\n- branch: ops/again'));
  assert.ok(!run.read(run.journal).includes('### 42'));
  assert.ok(!run.read(run.historyPath).includes('### 41'));

  merged(run.journal, 41);
  run.write(run.read(run.journal).replace('## This session\n', '## This session\n\nT2\n'));

  await run.handoff();

  assert.ok(!run.read(run.journal).includes('### 41'));
  assert.ok(run.read(run.historyPath).includes('### 41 Reopened'));
});

test('TC-journal-per-session-02 a crash after the history append with an owner line in the session leaves no second copy of it', async () => {
  run = await startedRun();
  run.write(journalWith(['## Previous session', '', 'P line', '', '- [ ] owner: Close it?', '', '## This session', '', 'T line', '']));

  assert.throws(() => rotateJournal(run.journal, failingRename), /disk full/);
  await run.handoff({ unasked: 'none' });

  assert.equal(run.read(run.historyPath), '## Session 1\n\nP line\n');
});
