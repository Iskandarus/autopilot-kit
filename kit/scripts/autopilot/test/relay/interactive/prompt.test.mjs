import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { recoverPrompt, recoverStep } from '../../../run/in-flight/recover.mjs';
import { promptArg, promptFileOf } from '../../../relay/session/prompt.mjs';
import { startLine } from '../../../relay/window/launch.mjs';
import { writeMark } from '../limit-resume/support.mjs';
import { relayHarness } from '../support.mjs';
import { closingText, drive, lead, turnEnd, typed } from './fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const ID = 'ffffffff-6666-4666-8666-666666666666';
const CUT = 'it exited with code 1 and no closing line';
const JOURNAL = [
  'Status: running',
  '# Autopilot run 2026-10-18 11:00',
  '',
  '## Tasks in flight',
  '',
  '### 7501 Upload queue',
  '- branch: flutter/upload-queue',
  '- worktree: D:/wt/flutter-a',
  '',
  '### 7502 Docs',
  '- branch: docs/notes',
  '- worktree: D:/wt/docs-b',
  '',
  '## Handoff',
  '',
].join('\n');
const WORKTREES = {
  'D:/wt/flutter-a': { status: '?? notes.md', diff: '1 file changed, 4 insertions' },
  'D:/wt/docs-b': { status: '', diff: '' },
};

let harness = null;

afterEach(async () => {
  await harness?.service.close();
  harness = null;
});

test('TC-relay-remote-control-04 the multi-line recover prompt is written whole to the prompt file and the command line points at it', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({
    ids: [ID],
    worktrees: WORKTREES,
    journalText: JOURNAL,
    windows: [{ writes: [{ at: 0, entries: [typed('recover'), lead(closingText('stopped', 0)), turnEnd()] }], onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }) }],
  });
  writeMark(harness.stateDir, { cut: CUT });

  assert.equal(await drive(harness.sessionClock, harness.start({ resume: true })), 0);

  const expected = recoverPrompt({ batch: 3, journal: harness.journal, why: CUT, tasks: recoverStep({ root: harness.root }).tasks });
  const file = promptFileOf(harness.runs, ID);
  assert.ok(expected.includes('\n  git status --short: ?? notes.md\n'), expected);
  assert.deepEqual(readFileSync(file), Buffer.from(expected));
  const [window] = harness.host.opened;
  assert.equal(window.args.at(-1), `/autopilot recover batch=3 from the journal ${harness.journal}; the full prompt is in ${file}, read it first`);
  assert.doesNotThrow(() => startLine({ title: window.title, command: window.command, args: window.args, minimized: true }));
});

const runsFolder = () => mkdtempSync(join(tmpdir(), 'autopilot-runs-'));

test('TC-relay-remote-control-04 a single line of 1000 characters stays on the command line and writes no file', () => {
  const runs = runsFolder();
  const prompt = 'a'.repeat(1000);

  assert.equal(promptArg(runs, ID, prompt), prompt);
  assert.equal(existsSync(promptFileOf(runs, ID)), false);
});

const toFile = {
  '1001 characters': 'a'.repeat(1001),
  'a %': '/autopilot start at 100%',
  'a !': '/autopilot start now!',
  'a first line that cannot pass': 'Say "hi" first.\nThen the rest.',
};

for (const [name, prompt] of Object.entries(toFile)) {
  test(`TC-relay-remote-control-04 a prompt with ${name} goes whole to the file and the argument says to read it`, () => {
    const runs = runsFolder();
    const file = promptFileOf(runs, ID);

    const arg = promptArg(runs, ID, prompt);

    assert.equal(readFileSync(file, 'utf8'), prompt);
    assert.equal(arg, `Read ${file} and follow it exactly.`);
    assert.doesNotThrow(() => startLine({ title: 'example-project relay 1 start ffffffff', args: [arg], minimized: true }));
  });
}
