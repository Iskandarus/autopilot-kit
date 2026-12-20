import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { sessionWorld } from '../../support/session/world.mjs';

const JOURNAL = [
  'Status: running',
  '# Autopilot run 2026-10-18 11:00',
  '',
  '## Tasks in flight',
  '',
  '### 7501 Upload queue',
  '- branch: flutter/upload-queue',
  '- worktree: D:/wt/flutter-a',
  '- agent: a1 | flutter | sonnet | 2026-10-18T11:20:00Z | 40000',
  '',
  '### 7502 Docs',
  '- branch: docs/notes',
  '- worktree: D:/wt/docs-b',
  '',
  '## Handoff',
  '',
].join('\n');

const WORKTREES = {
  'D:/wt/flutter-a': { status: 'M app/lib/a.dart', diff: '1 file changed, 4 insertions' },
  'D:/wt/docs-b': { status: '', diff: '' },
};

let harness;

afterEach(() => harness.service.close());

test('TC-batch-sessions-04 the recover step reads what each worktree in flight shows, as the prompt of a fresh agent carries it', async () => {
  harness = await sessionWorld({ worktrees: WORKTREES, journalText: JOURNAL });

  const read = await steps.recover({ root: harness.root, stateDir: harness.stateDir });

  assert.equal(read.ok, true);
  assert.deepEqual(read.tasks.map(({ issue, title, worktree, status, diff }) => ({ issue, title, worktree, status, diff })), [
    { issue: 7501, title: 'Upload queue', worktree: 'D:/wt/flutter-a', status: 'M app/lib/a.dart', diff: '1 file changed, 4 insertions' },
    { issue: 7502, title: 'Docs', worktree: 'D:/wt/docs-b', status: 'clean', diff: 'no diff' },
  ]);
});
