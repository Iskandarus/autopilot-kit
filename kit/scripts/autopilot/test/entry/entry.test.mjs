import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStep, steps, withStop } from '../../skill.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';

const AUTOPILOT = fileURLToPath(new URL('../../', import.meta.url));
const SKILL = `${AUTOPILOT}skill.mjs`;
const golden = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const USAGE_LINE = '//   node scripts/autopilot/skill.mjs';

function answerOf(...args) {
  const { cwd, env } = childEnvironment({ NODE_NO_WARNINGS: '1' });
  const child = spawnSync(process.execPath, [SKILL, ...args], { cwd, env, encoding: 'utf8' });
  return { stdout: child.stdout, status: child.status };
}

test('TC-skill-entry-room-01 skill.mjs is at most 250 lines and keeps its exports', () => {
  const lines = readFileSync(SKILL, 'utf8').trimEnd().split('\n').length;

  assert.ok(lines <= 250, `${lines} lines`);
  assert.equal(typeof runStep, 'function');
  assert.equal(typeof withStop, 'function');
  assert.equal(typeof steps.start, 'function');
});

test('TC-skill-entry-room-02 the entry folder holds at most 7 files and no module sits loose at the root', () => {
  const inFolder = readdirSync(`${AUTOPILOT}entry`, { withFileTypes: true }).filter((entry) => entry.isFile());
  const loose = readdirSync(AUTOPILOT, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.mjs')).map((entry) => entry.name).sort();

  assert.ok(inFolder.length >= 1 && inFolder.length <= 7, `${inFolder.length} files`);
  assert.deepEqual(loose, ['baseline.mjs', 'gates.mjs', 'relay.mjs', 'shell.mjs', 'skill.mjs']);
});

test('TC-skill-entry-room-03 no step and an unknown step print the same line and exit 2', () => {
  const expected = golden('usage.golden.txt');
  const none = answerOf();
  const unknown = answerOf('bogus-step');

  assert.equal(none.stdout + unknown.stdout, expected);
  assert.equal(none.status, 2);
  assert.equal(unknown.status, 2);
});

test('TC-skill-entry-room-04 the usage lines of the header and the names of the steps are unchanged', () => {
  const usage = readFileSync(SKILL, 'utf8').split('\n').filter((line) => line.startsWith(USAGE_LINE));

  assert.equal(`${usage.join('\n')}\n`, golden('usage-header.golden.txt'));
  assert.equal(`${Object.keys(steps).join('\n')}\n`, golden('steps.golden.txt'));
});

test('TC-skill-entry-room-05 the moved steps answer as before', async () => {
  const context = { root: '/x', stateDir: '', service: { reportLimits: async () => null } };
  const answer = (name, args) => steps[name](context, args);

  assert.deepEqual(await answer('begin', ['x', 'main']), { ok: false, reason: 'Name the issue by its number: begin <issue> <branch> [--here].' });
  assert.deepEqual(await answer('begin', ['7', 'main', '--bad']), { ok: false, reason: 'begin takes only --here after the branch.' });
  assert.match((await answer('agent', ['7', 'nobody'])).reason, /^Agent is one of .+, none\.$/);
  assert.deepEqual(await answer('status', ['7', 'nonsense']), { ok: false, reason: 'Status is one of backlog, todo, progress, review, readytest, test, blocked, cancelled.' });
  assert.deepEqual(await answer('depend', ['3', '3']), { ok: false, reason: 'Name two different issues: depend <issue> <blocking issue>.' });
  assert.deepEqual(await answer('limit', ['5h', '99']), { ok: false, reason: 'Use a whole percent from 1 to 90, or reset.' });

  const folder = mainFolder();
  const refusal = /^The main folder is on a detached HEAD, not main: no autopilot run uses it until it is back on main, with done-here after the merge\.$/;
  for (const name of ['start', 'next']) {
    const refused = await steps[name]({ ...folder, service: context.service });
    assert.equal(refused.ok, false, name);
    assert.match(refused.reason, refusal, name);
  }
});
