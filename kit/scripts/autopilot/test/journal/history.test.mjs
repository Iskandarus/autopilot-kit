import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { analyze } from '../../analyze/analyze.mjs';
import { tasksInFlight } from '../../relay/journal.mjs';
import { copyRun, PRICES } from '../analyze/support.mjs';
import { closing, relayHarness } from '../relay/support.mjs';
import { historyPathOf } from '../../run/rotate.mjs';

let harness;

afterEach(() => harness?.service.close());

const analyzed = (run) => analyze(run.journal, { prices: PRICES, projects: run.projects }).metrics;

test('TC-journal-per-session-06 the analyzer reads the history file, so a merged task and its agent cost are measured as before the rotation', () => {
  const whole = copyRun('basic');
  const before = analyzed(whole);
  const rotated = copyRun('basic');
  const text = readFileSync(rotated.journal, 'utf8');
  const block = text.slice(text.indexOf('### 7401'), text.indexOf('### 7402'));
  writeFileSync(rotated.journal, text.replace(block, ''));

  const without = analyzed(rotated);
  writeFileSync(historyPathOf(rotated.journal), `## Session 1\n\nolder notes\n\n${block}`);
  const after = analyzed(rotated);

  assert.equal(without.tasks['7401'].cost, 0);
  assert.equal(after.tasks['7401'].cost, 0.042);
  assert.deepEqual(after.tasks['7401'], before.tasks['7401']);
  assert.equal(after.totalCost, before.totalCost);
});

const LAYOUT = [
  'Status: running', '# Autopilot run 2026-10-18 11:00', '', '## Open items', '', '- [ ] one', '',
  '## State', '', '### 7501 Upload queue', '- branch: flutter/upload-queue', '- worktree: D:/wt/flutter-a', '- agent: a1 | flutter | sonnet | 2026-10-18T11:20:00Z | 40000', '',
  '## Previous session', '', '### 9999 Mentioned in passing', '- worktree: D:/wt/not-a-task', '', '## This session', '', '',
].join('\n');

test('TC-journal-per-session-06 tasksInFlight reads the tasks of the State section and not headings inside the sessions', () => {
  assert.deepEqual(tasksInFlight(LAYOUT), [
    { issue: 7501, title: 'Upload queue', worktree: 'D:/wt/flutter-a', agents: [{ id: 'a1', role: 'flutter', ended: false }] },
  ]);
});

test('TC-journal-per-session-06 the relay prompts still name the journal path with the new layout', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2', 'S3'], journalText: LAYOUT, worktrees: { 'D:/wt/flutter-a': { status: '', diff: '' } } });
  harness.plan([{ closing: closing('batch_done', 1) }, { exit: 137 }, { closing: closing('nothing_left', 0) }]);
  const finished = harness.start({ batch: 1 });
  await harness.pollOrEnd(finished);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  const [, resumed, recovered] = harness.calls().map((call) => call.prompt);
  assert.equal(resumed, `/autopilot batch=1 continue from the journal ${harness.journal}`);
  assert.match(recovered, new RegExp(`^/autopilot recover batch=1 from the journal ${harness.journal.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`));
  assert.ok(recovered.includes('- 7501 Upload queue, worktree D:/wt/flutter-a'), recovered);
  assert.ok(!recovered.includes('9999'));
});

test('TC-machine-load-02 the first owner poll is awaited as an event, and the prompts still name the journal and the task in flight', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2', 'S3'], journalText: LAYOUT, worktrees: { 'D:/wt/flutter-a': { status: '', diff: '' } } });
  harness.plan([{ closing: closing('batch_done', 1) }, { exit: 137 }, { closing: closing('nothing_left', 0) }]);
  const finished = harness.start({ batch: 1 });
  await harness.pollOrEnd(finished);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  const [, resumed, recovered] = harness.calls().map((call) => call.prompt);
  assert.equal(resumed, `/autopilot batch=1 continue from the journal ${harness.journal}`);
  assert.ok(recovered.startsWith(`/autopilot recover batch=1 from the journal ${harness.journal}`), recovered);
  assert.ok(recovered.includes('- 7501 Upload queue, worktree D:/wt/flutter-a'), recovered);
  assert.ok(!recovered.includes('9999'));
});

test('TC-machine-load-02 a relay that throws before its first owner poll fails the wait with its own error', async () => {
  harness = await relayHarness({ ids: ['S1'], journalText: LAYOUT });
  harness.plan([{ closing: closing('nothing_left', 0) }]);
  const finished = harness.start({ newId: () => { throw new Error('the relay failed on its own'); } });

  await assert.rejects(harness.pollOrEnd(finished), /the relay failed on its own/);
});

test('TC-machine-load-02 a relay that ends before its first owner poll fails the wait and says so', async () => {
  harness = await relayHarness({ ids: ['S1'], journalText: LAYOUT });
  harness.plan([{ closing: closing('nothing_left', 0) }]);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  const finished = harness.start({ batch: 1 });

  await assert.rejects(harness.pollOrEnd(finished), /The relay ended before its owner poll./);
});
