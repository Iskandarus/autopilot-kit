import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { closingLine } from '../../relay/session/run.mjs';
import { steps } from '../../skill.mjs';
import { closing, relayHarness, sessionLayout, until } from './support.mjs';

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

test('TC-batch-sessions-04 after a session cut with code 137 the next prompt starts with recover and carries what the recover step read from each worktree', async () => {
  harness = await relayHarness({
    ids: ['S1', 'S2'],
    worktrees: WORKTREES,
    journalText: JOURNAL,
  });
  harness.plan([{ exit: 137, files: sessionLayout(harness, 'S1') }, { closing: closing('nothing_left', 0) }]);
  const context = { root: harness.root, stateDir: harness.stateDir };
  const finished = harness.start({ batch: 2 });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  const [cut, recovery] = harness.calls();
  assert.equal(cut.prompt, '/autopilot batch=2 start');
  const { prompt } = recovery;
  assert.match(prompt.replace(/^\/autopilot /, ''), /^recover /);
  assert.match(prompt, /The last session was cut: it exited with code 137 and no closing line/);
  assert.match(prompt, /fresh agent with a recovery brief/);
  assert.ok(prompt.includes(`- 7501 Upload queue, worktree D:/wt/flutter-a\n  git status --short: M app/lib/a.dart\n  git diff --stat origin/main...HEAD: 1 file changed, 4 insertions`), prompt);
  assert.ok(prompt.includes(`- 7502 Docs, worktree D:/wt/docs-b\n  git status --short: clean\n  git diff --stat origin/main...HEAD: no diff`), prompt);
  const read = await steps.recover(context);
  assert.deepEqual(read.tasks.map(({ worktree, status, diff }) => ({ worktree, status, diff })), [
    { worktree: 'D:/wt/flutter-a', status: 'M app/lib/a.dart', diff: '1 file changed, 4 insertions' },
    { worktree: 'D:/wt/docs-b', status: 'clean', diff: 'no diff' },
  ]);
  assert.ok(harness.order.indexOf('report run-2026-10-18-1100.report.html') < harness.order.indexOf('cleared S1'));
  assert.equal(existsSync(join(harness.projects, 'S1', 'subagents')), false);
  assert.equal(existsSync(join(harness.temp, 'S1', 'tasks')), false);
  assert.equal(existsSync(join(harness.projects, 'S1.jsonl')), true);
});

test('a closing line with agents still running, or none at all, is not a clean end', () => {
  assert.deepEqual(closingLine('Done.\n{"status":"batch_done","handedOver":1,"agentsRunning":0}'), { status: 'batch_done', handedOver: 1, agentsRunning: 0 });
  assert.equal(closingLine('Done.\n{"status":"batch_done","handedOver":1,"agentsRunning":2}').agentsRunning, 2);
  assert.equal(closingLine('Done.'), null);
  assert.equal(closingLine('{"status":"finished","handedOver":1,"agentsRunning":0}'), null);
});

test('a closing line in a code fence or followed by blank lines still counts', () => {
  const line = '{"status":"nothing_left","handedOver":0,"agentsRunning":0}';
  const expected = { status: 'nothing_left', handedOver: 0, agentsRunning: 0 };

  assert.deepEqual(closingLine(`Done.\n\`\`\`json\n${line}\n\`\`\`\n`), expected);
  assert.deepEqual(closingLine(`Done.\n\`\`\`\n${line}\n\`\`\``), expected);
  assert.deepEqual(closingLine(`Done.\n\`${line}\`\n\n`), expected);
});
