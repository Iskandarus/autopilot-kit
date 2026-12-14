import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { merged, startedRun } from '../../journal/support.mjs';

const LINE = '- [ ] owner: Close the finished parent?';
const REASON = { unasked: 'the service does not answer' };

let run;

afterEach(() => run.close());

const journalWith = (parts) => ['Status: running', '# Autopilot run 2026-10-20 09:00', '', ...parts, ''].join('\n');
const countOf = (text) => text.split('\n').filter((line) => line === LINE).length;
const openItemsOf = (text) => text.split('## Open items')[1].split('\n## ')[0];
const historyOf = () => (existsSync(run.historyPath) ? run.read(run.historyPath) : '');

test('an unticked owner line of Previous session stays in Open items when the session goes to the history file', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', '- [ ] work item', '', '## State', '', '## Previous session', '', 'P text', LINE, '', '## This session', '', 'T text', '']));

  const result = await run.handoff(REASON);

  assert.equal(result.ok, true);
  assert.deepEqual(result.unasked, ['Close the finished parent?']);
  assert.equal(countOf(historyOf()), 0);
  assert.match(historyOf(), /P text/);
  assert.equal(countOf(run.read(run.journal)), 1);
  assert.ok(run.read(run.journal).includes(`- [ ] work item\n${LINE}\n`));
  assert.deepEqual((await run.start()).unasked, ['Close the finished parent?']);
});

test('a late handoff keeps the unticked owner line once, even when Open items holds it already', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', LINE, '', '## State', '', '## Previous session', '', 'P text', LINE, '  ' + LINE, '', '## This session', '', 'T text', '']));

  const result = await run.handoff({ rotatedLate: true });

  assert.equal(result.ok, true);
  assert.equal(countOf(historyOf()), 0);
  assert.equal(countOf(run.read(run.journal)), 1);
  assert.match(openItemsOf(run.read(run.journal)), /^\n\n- \[ \] owner: Close the finished parent\?\n\n?$/);
});

test('an unticked owner line of a merged task or a ticked item stays, and the rest goes to the history file', async () => {
  run = await startedRun();
  run.write(journalWith([
    '## Open items', '', '- [x] ship it', '  - [ ] owner: Keep the old name?', '- [ ] still open', '',
    '## State', '', '### 11 Pause an upload', '- branch: ops/pause', LINE, '', '### 12 Rename a tag', '- branch: ops/rename', '',
    '## Previous session', '', 'P', '', '## This session', '', 'T', '',
  ]));
  merged(run.journal, 11);

  const result = await run.handoff(REASON);

  const journal = run.read(run.journal);
  assert.equal(result.ok, true);
  assert.deepEqual(result.unasked, ['Keep the old name?', 'Close the finished parent?']);
  assert.equal(countOf(journal), 1);
  assert.ok(journal.includes('- [ ] owner: Keep the old name?'));
  assert.equal(countOf(historyOf()), 0);
  assert.ok(historyOf().includes('- branch: ops/pause'));
  assert.ok(historyOf().includes('- [x] ship it'));
  assert.ok(!journal.includes('### 11'));
});

test('the split of an old journal layout keeps the unticked owner line of an old session', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', '## Session old one', 'old one', LINE, '', '## Session old two', 'old two', '', '## State', '']));

  const started = await run.start();

  assert.deepEqual(started.unasked, ['Close the finished parent?']);
  assert.equal(countOf(historyOf()), 0);
  assert.match(historyOf(), /old one/);
  assert.equal(countOf(run.read(run.journal)), 1);
});

test('a journal with no unticked owner line rotates as it always did', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', '- [x] done', '- [ ] Tell the owner', '', '## State', '', 'state', '', '## Previous session', '', 'P', '', '## This session', '', 'T', '']));

  await run.handoff();

  assert.equal(run.read(run.journal), journalWith(['## Open items', '', '- [ ] Tell the owner', '', '## State', '', 'state', '', '## Previous session', '', 'T', '- leftovers: none in the ledger', '', '## This session']));
  assert.equal(run.read(run.historyPath), '## Session 1\n\nP\n\n### Dropped open items\n\n- [x] done\n');
});

test('an owner line first in the session body leaves the body without a leading blank line', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', '## Previous session', '', LINE, '', 'P', '', '## This session', '', 'T', '']));

  await run.handoff(REASON);

  assert.equal(run.read(run.historyPath), '## Session 1\n\nP\n');
});

test('an owner line that differs from the one in Open items only by capitals is kept once', async () => {
  run = await startedRun();
  run.write(journalWith(['## Open items', '', LINE.toLowerCase(), '', '## Previous session', '', 'P', '', LINE, '', '## This session', '', 'T', '']));

  await run.handoff(REASON);

  assert.equal(openItemsOf(run.read(run.journal)).toLowerCase().split(LINE.toLowerCase()).length, 2);
});
