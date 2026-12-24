import { HOME, TEMP, mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'node:test';
import { projectName } from '../../../analyze/read/folders.mjs';
import { config, useConfig } from '../../../config/active.mjs';
import { clearSession } from '../../../run/clear/remove.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { snapshot, write } from '../../support/session/world.mjs';
import { FAKE, addFake, removeFake } from '../support.mjs';

const NOW = Date.parse('2026-10-18T12:00:00.000Z');
const MINUTE = 60 * 1000;
const TASK = '7501 Upload queue';

let previous = null;

afterEach(() => {
  if (previous) useConfig(previous);
  previous = null;
  removeFake();
});

function useFake(reads) {
  addFake(reads);
  previous = useConfig({ ...config(), runtime: FAKE });
}

function world(agents) {
  const github = fakeGitHub();
  const context = { ...mainFolder(), now: () => NOW };
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  const lines = agents.map(([id, role, mark = '']) => `- agent: ${id} | ${role} | sonnet | 2026-10-18T11:00:00Z | 1000${mark}`);
  writeFileSync(join(runs, 'run-2026-10-18-1100.md'), ['Status: running', '# Autopilot run 2026-10-18 11:00', '', '## Tasks in flight', '', `### ${TASK}`, ...lines, '', '## Handoff', ''].join('\n'));
  writeFileSync(join(runs, 'run-2026-10-18-1100.events.jsonl'), '{"ts":"2026-10-18T11:00:00.000Z","event":"session_start","session":"S1"}\n');
  return { context, main: dirname(github.commonDir) };
}

test('TC-runtime-agents-usage-01 with claude-code stalled lists the silent agent and the one with no transcript, and no unknown', async () => {
  const { context, main } = world([['D', 'reviewer'], ['E', 'flutter']]);
  const subagents = join(HOME, '.claude', 'projects', projectName(main), 'S1', 'subagents');
  mkdirSync(subagents, { recursive: true });
  const transcript = join(subagents, 'agent-D.jsonl');
  writeFileSync(transcript, '{"type":"assistant"}\n');
  const changed = new Date(NOW - 31 * MINUTE);
  utimesSync(transcript, changed, changed);
  const none = { agent: 'E', task: TASK, role: 'flutter', lastLine: 'no transcript' };

  const usual = await steps.stalled(context, []);
  const long = await steps.stalled(context, ['100000']);

  assert.deepEqual(usual.stalled, [{ agent: 'D', task: TASK, role: 'reviewer', lastLine: '2026-10-18T11:29:00.000Z' }, none]);
  assert.equal(Object.hasOwn(usual, 'unknown'), false);
  assert.deepEqual(long.stalled, [none]);
  assert.equal(Object.hasOwn(long, 'unknown'), false);
});

test('TC-runtime-agents-usage-02 an agent whose activity the runtime cannot read is named unknown, apart from the stalled, and an ended one nowhere', async () => {
  useFake({ lastActivity: (mainFolder, sessions, agent) => (agent === 'B' ? { known: false } : { known: true, at: NOW - 40 * MINUTE }) });
  const { context } = world([['A', 'flutter'], ['B', 'reviewer'], ['C', 'ops', ' | ended']]);

  const result = await steps.stalled(context, []);

  assert.deepEqual(result.stalled, [{ agent: 'A', task: TASK, role: 'flutter', lastLine: new Date(NOW - 40 * MINUTE).toISOString() }]);
  assert.deepEqual(result.unknown, [{ agent: 'B', task: TASK, role: 'reviewer' }]);
});

test('clearing a session removes only the folders the runtime names', () => {
  useFake({});
  const { main } = world([]);
  const projects = join(HOME, '.claude', 'projects', projectName(main));
  const kept = join(projects, 'S1', 'subagents', 'agent-A.jsonl');
  const named = join(TEMP, 'runtime-files', 'S1');
  write({ [kept]: 'x', [join(named, 'a.txt')]: 'y' });

  assert.deepEqual(clearSession(main, 'S1'), { ok: true, session: 'S1', removed: [], busy: [] });
  addFake({ sessionFiles: () => [{ base: dirname(named), target: named }] });
  assert.deepEqual(clearSession(main, 'S1').removed, [named]);
  assert.deepEqual(Object.keys(snapshot(projects, dirname(named))), [kept]);
});

test('a folder the runtime names outside its base, or the base itself, is refused and left with its content', () => {
  useFake({});
  const { main } = world([]);
  const base = join(TEMP, 'runtime-bounds', 'base');
  const beside = join(TEMP, 'runtime-bounds', 'beside');
  const inside = join(base, 'S1');
  write({ [join(base, 'kept.txt')]: 'x', [join(beside, 'deep', 'kept.txt')]: 'y', [join(inside, 'gone.txt')]: 'z' });
  addFake({ sessionFiles: () => [beside, base, inside].map((target) => ({ base, target })) });
  const before = snapshot(beside);

  const result = clearSession(main, 'S1');

  assert.equal(result.ok, false);
  assert.deepEqual(result.removed, [inside]);
  assert.equal(result.reason, `Not inside its base folder, refused and left as it is: ${beside}, ${base}.`);
  assert.deepEqual(snapshot(beside), before);
  assert.equal(existsSync(join(base, 'kept.txt')), true);
});
