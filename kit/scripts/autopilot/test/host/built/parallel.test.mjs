import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { setTimeout as later } from 'node:timers/promises';
import { useConfig } from '../../../config/active.mjs';
import { ARGS, UNCOVERED, configWith, hostedProject } from '../support.mjs';

const CALLER = join(import.meta.dirname, 'many-calls.mjs');
const CALLERS = 4;
const CALLS = 8;
const HELD = ['EPERM', 'EACCES', 'EBUSY'];

afterEach(() => useConfig(null));

function startCaller(root) {
  const child = spawn(process.execPath, [CALLER, root, String(CALLS), ...ARGS], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const chunks = [];
  const errors = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.stderr.on('data', (chunk) => errors.push(chunk));
  const ended = once(child, 'close').then(([code]) => ({ code, errors: errors.join(''), printed: chunks.join('').replace(/^ready\n/, '') }));
  return { child, ready: once(child.stdout, 'data'), ended };
}

function contentAt(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    return HELD.includes(error.code) ? null : error.code;
  }
}

test('processes that ask for a session at once all get the settings, and a reader never meets a missing or a half-written file', async () => {
  const project = hostedProject({ merged: configWith({ bans: ['gh api'], tokenVariable: UNCOVERED }) });
  const first = await project.hostSession(...ARGS);
  const whole = readFileSync(project.built, 'utf8');
  const callers = Array.from({ length: CALLERS }, () => startCaller(project.root));
  await Promise.all(callers.map(({ ready }) => ready));
  let calling = true;
  const all = Promise.all(callers.map(({ ended }) => ended)).finally(() => { calling = false; });
  for (const { child } of callers) child.stdin.write('go\n');

  const met = new Map();
  while (calling) {
    const content = contentAt(project.built);
    met.set(content, (met.get(content) ?? 0) + 1);
    await later(1);
  }
  const ends = await all;

  assert.deepEqual(ends.map(({ code, errors }) => ({ code, errors })), Array(CALLERS).fill({ code: 0, errors: '' }));
  assert.deepEqual(ends.flatMap(({ printed }) => JSON.parse(printed)), Array(CALLERS * CALLS).fill(first));
  assert.ok(met.get(whole) > 0);
  assert.deepEqual([...met.keys()].filter((content) => content !== null && content !== whole), []);
  assert.deepEqual(readdirSync(project.stateDir), ['session-settings.json']);
});
