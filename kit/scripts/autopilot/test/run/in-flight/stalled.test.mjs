import { HOME, mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { projectName } from '../../../analyze/read/folders.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const NOW = Date.parse('2026-10-18T12:00:00.000Z');
const AGES = { A: 0, B: 29, C: 30, D: 31, F: 40 };
const ENDED = new Set(['F']);

let context;
let subagents;

function journalWith(agents) {
  return [
    'Status: running',
    '# Autopilot run 2026-10-18 11:00',
    '',
    '## Tasks in flight',
    '',
    '### 7501 Upload queue',
    '- worktree: D:/wt/flutter-a',
    ...agents.map((agent) => `- agent: ${agent} | ${agent === 'D' ? 'reviewer' : 'flutter'} | sonnet | 2026-10-18T11:00:00Z | 1000${ENDED.has(agent) ? ' | ended' : ''}`),
    '',
    '## Handoff',
    '',
  ].join('\n');
}

function setUp(agents) {
  const github = fakeGitHub();
  context = { ...mainFolder(), now: () => NOW };
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, 'run-2026-10-18-1100.md'), journalWith(agents));
  writeFileSync(join(runs, 'run-2026-10-18-1100.events.jsonl'), '{"ts":"2026-10-18T11:00:00.000Z","event":"session_start","session":"S1"}\n');
  subagents = join(HOME, '.claude', 'projects', projectName(dirname(github.commonDir)), 'S1', 'subagents');
  mkdirSync(subagents, { recursive: true });
  for (const [agent, minutes] of Object.entries(AGES)) {
    const file = join(subagents, `agent-${agent}.jsonl`);
    writeFileSync(file, '{"type":"assistant"}\n');
    const changed = new Date(NOW - minutes * 60 * 1000);
    utimesSync(file, changed, changed);
  }
}

beforeEach(() => setUp(Object.keys(AGES)));

test('TC-batch-sessions-05 stalled with no argument lists only the agent silent for longer than 30 minutes, with its task, role and last line', async () => {
  const result = await steps.stalled(context, []);

  assert.equal(result.minutes, 30);
  assert.deepEqual(result.stalled, [{ agent: 'D', task: '7501 Upload queue', role: 'reviewer', lastLine: '2026-10-18T11:29:00.000Z' }]);
});

test('TC-batch-sessions-05 stalled 10 lists B, C and D', async () => {
  const result = await steps.stalled(context, ['10']);

  assert.deepEqual(result.stalled.map(({ agent }) => agent), ['B', 'C', 'D']);
  assert.deepEqual(result.stalled.map(({ lastLine }) => lastLine), ['2026-10-18T11:31:00.000Z', '2026-10-18T11:30:00.000Z', '2026-10-18T11:29:00.000Z']);
});

test('TC-batch-sessions-05 an agent whose transcript file does not exist is listed as no transcript', async () => {
  setUp([...Object.keys(AGES), 'E']);

  const result = await steps.stalled(context, []);

  assert.deepEqual(result.stalled, [
    { agent: 'D', task: '7501 Upload queue', role: 'reviewer', lastLine: '2026-10-18T11:29:00.000Z' },
    { agent: 'E', task: '7501 Upload queue', role: 'flutter', lastLine: 'no transcript' },
  ]);
});

test('TC-batch-sessions-05 an agent marked ended is never listed, however long its transcript has been silent', async () => {
  for (const minutes of [[], ['0']]) {
    const result = await steps.stalled(context, minutes);

    assert.equal(result.stalled.some(({ agent }) => agent === 'F'), false);
  }
});
