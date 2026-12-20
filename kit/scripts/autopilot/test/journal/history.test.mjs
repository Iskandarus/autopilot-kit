import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyze } from '../../analyze/analyze.mjs';
import { tasksInFlight } from '../../run/in-flight/tasks.mjs';
import { copyRun, PRICES } from '../analyze/support.mjs';
import { historyPathOf } from '../../run/rotate.mjs';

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
