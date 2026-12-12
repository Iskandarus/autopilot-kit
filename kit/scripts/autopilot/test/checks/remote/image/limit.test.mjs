import { environment, fullStderr, ownFolder, serveCommit, served } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { runCheck } from '../../../../checks/remote/image/entrypoint.mjs';
import { alive, endTree } from '../../../../process-tree/end.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';

const LIMIT = { AUTOPILOT_LIMIT_SECONDS: '5' };
const LIMIT_LINE = 'autopilot-entrypoint: the limit of 5 seconds was reached\n';

const WAITING = "const note = (file) => { const { renameSync, writeFileSync } = require('node:fs'); writeFileSync(file + '.part', String(process.pid)); renameSync(file + '.part', file); }; setInterval(() => {}, 1000);";
const CHILD = `${WAITING} note(process.argv[1]);`;
const PARENT = `${WAITING} note(process.argv[1]); require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(CHILD)}, process.argv[2]], { stdio: 'ignore', windowsHide: true });`;

async function until(condition) {
  while (!condition()) await pause(25);
}

/** The check started on a stepped clock with the limit of 5 seconds: its clock, what it wrote and its answer once it has one. */
function begun(command, url) {
  const clock = fakeClock({ stepped: true });
  const state = { clock, err: '', code: null };
  state.answer = runCheck(command, { env: environment(url, LIMIT), sleep: clock.sleep, err: (text) => { state.err += text; } }).then((code) => { state.code = code; });
  return state;
}

test('TC-kit-check-image-04 past the limit the command and its child are ended and the code is 124', { timeout: 120000 }, async (t) => {
  const folder = ownFolder();
  const files = ['parent.pid', 'child.pid'].map((name) => join(folder, name));
  const check = begun([process.execPath, '-e', PARENT, ...files], await serveCommit(t));
  await until(() => check.code !== null || files.every(existsSync));
  assert.equal(check.code, null);
  const pids = files.map((file) => Number(readFileSync(file, 'utf8')));
  t.after(() => endTree(pids[0]));

  check.clock.advance(4999);
  await pause(50);
  assert.deepEqual(pids.map(alive), [true, true]);
  assert.equal(check.code, null);

  check.clock.advance(1);
  await check.answer;
  assert.equal(check.code, 124);
  assert.equal(check.err, LIMIT_LINE);
  await until(() => !pids.some(alive));
});

test('the limit counts from the start, so a download that hangs ends with 124', async (t) => {
  const asked = Promise.withResolvers();
  const check = begun([process.execPath, '-e', ''], await served(t, () => asked.resolve()));
  await asked.promise;
  check.clock.advance(5000);
  await check.answer;
  assert.equal(check.code, 124);
  assert.equal(check.err, LIMIT_LINE);
});

test('TC-kit-check-image-08 the limit gives 124 when stderr takes no line', async (t) => {
  const asked = Promise.withResolvers();
  const clock = fakeClock({ stepped: true });
  const env = environment(await served(t, () => asked.resolve()), LIMIT);
  const code = runCheck([process.execPath, '-e', ''], { env, sleep: clock.sleep, err: fullStderr });
  await asked.promise;
  clock.advance(5000);
  assert.equal(await code, 124);
});
