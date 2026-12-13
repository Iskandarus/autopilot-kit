import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { text } from '../../service/texts.mjs';
import { markPosted, openState, updateState, wasPosted } from '../../service/state.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { otherWriter, stateClock } from '../service/state/support.mjs';

const SHA = '5e1f00d0000000000000000000000000000000aa';
const TOOLS = /^(flutter|dart|node)/;

let service;
let github;
let context;

const ran = () => github.commands.filter((line) => TOOLS.test(line));

beforeEach(async () => {
  service = await fakeService();
  github = fakeGitHub({ originMain: SHA });
  context = { ...mainFolder(), service: service.client() };
});

afterEach(() => service.close());

test('TC-quality-gates-06 baseline names the failed check, gives the log, tells the owner once and records nothing', async () => {
  github.failing.add('flutter test');

  const result = await steps.baseline(context);

  assert.equal(result.ok, false);
  assert.equal(result.result, 'fail');
  assert.equal(result.sha, SHA);
  assert.deepEqual(result.failures, ['flutter test']);
  assert.match(result.log, /baseline-5e1f00d\.log$/);
  assert.match(readFileSync(result.log, 'utf8'), /=> flutter test failed/);
  assert.equal(service.state.notices.length, 1);
  assert.equal(service.state.notices[0].text, text('baselineRed', { sha: SHA.slice(0, 7), failures: 'flutter test', log: result.log }));
  assert.equal(openState(context.stateDir).data.baselineGreen, undefined);
});

test('TC-quality-gates-06 baseline passes when every check passes, and records the commit', async () => {
  const result = await steps.baseline(context);

  assert.equal(result.ok, true);
  assert.equal(result.result, 'pass');
  assert.equal(result.sha, SHA);
  assert.deepEqual(ran(), [
    'flutter pub get',
    'dart format --output=none --set-exit-if-changed lib test integration_test',
    'flutter analyze',
    'flutter test',
    'node --test scripts/**/*.test.mjs',
    'node scripts/check-repo-form.mjs',
  ]);
  assert.equal(openState(context.stateDir).data.baselineGreen, SHA);
  assert.deepEqual(service.state.notices, []);
});

test('TC-quality-gates-06 baseline skips a commit already recorded green and runs nothing', async () => {
  updateState(context.stateDir, (data) => Object.assign(data, { baselineGreen: SHA }));

  const result = await steps.baseline(context);

  assert.deepEqual(result, { ok: true, result: 'skipped', sha: SHA });
  assert.deepEqual(ran(), []);
});

test('baseline checks a new commit after an older one was green', async () => {
  updateState(context.stateDir, (data) => Object.assign(data, { baselineGreen: 'older' }));

  assert.equal((await steps.baseline(context)).result, 'pass');
});

test('baseline refuses a main folder that is dirty or on another branch, and runs nothing', async () => {
  github.dirty = true;
  assert.equal((await steps.baseline(context)).result, 'refused');
  github.dirty = false;
  github.branch = 'ops/other';
  assert.equal((await steps.baseline(context)).ok, false);
  assert.deepEqual(ran(), []);
});

test('start says whether main still has to be checked, without running the checks', async () => {
  const before = await steps.start(context);

  assert.equal(before.baselineNeeded, true);
  assert.equal(before.sha, SHA);
  updateState(context.stateDir, (data) => Object.assign(data, { baselineGreen: SHA }));
  assert.equal((await steps.start(context)).baselineNeeded, false);
  assert.deepEqual(ran(), []);
});

test('baseline answers refused, runs nothing and throws nothing when git pull --ff-only fails', async () => {
  github.failing.add('git pull --ff-only');

  const result = await steps.baseline(context);

  assert.equal(result.ok, false);
  assert.equal(result.result, 'refused');
  assert.match(result.reason, /could not be updated/);
  assert.deepEqual(ran(), []);
  assert.deepEqual(service.state.notices, []);
});

test('baseline records the red commit, checks it again, and tells the owner only once', async () => {
  github.failing.add('flutter test');

  await steps.baseline(context);
  assert.equal(openState(context.stateDir).data.baselineRed, SHA);
  const second = await steps.baseline(context);

  assert.equal(second.result, 'fail');
  assert.equal(ran().filter((line) => line === 'flutter test').length, 2);
  assert.equal(service.state.notices.length, 1);
});

test('baseline tells the owner again for a new red commit and forgets the red one once green', async () => {
  github.failing.add('flutter test');
  updateState(context.stateDir, (data) => Object.assign(data, { baselineRed: 'older' }));

  await steps.baseline(context);
  assert.equal(service.state.notices.length, 1);
  github.failing.delete('flutter test');
  await steps.baseline(context);

  const after = openState(context.stateDir).data;
  assert.equal(after.baselineGreen, SHA);
  assert.equal(after.baselineRed, undefined);
});

test('TC-check-timeout-tree-05 baseline names a timed-out check among the failures and in timedOut', async () => {
  github.timingOut.add('flutter test');

  const result = await steps.baseline(context);

  assert.equal(result.result, 'fail');
  assert.deepEqual(result.failures, ['flutter test']);
  assert.deepEqual(result.timedOut, ['flutter test']);
  assert.match(readFileSync(result.log, 'utf8'), /=> flutter test timed out after 0 min \(limit 30 min\)\n/);
});

test('TC-check-timeout-tree-05 baseline answers timedOut [] for a check that fails with status 1', async () => {
  github.failing.add('flutter test');

  const result = await steps.baseline(context);

  assert.equal(result.result, 'fail');
  assert.deepEqual(result.failures, ['flutter test']);
  assert.deepEqual(result.timedOut, []);
});

for (const red of [false, true]) {
  test(`a ${red ? 'red' : 'green'} baseline keeps what another step wrote into the state while its checks ran`, async () => {
    if (red) github.failing.add('flutter test');
    const inner = replaceRunner((command, args, options) => {
      if (command === 'flutter' && args[0] === 'test') markPosted(context.stateDir, 'card 12 40 head');
      return inner(command, args, options);
    });

    assert.equal((await steps.baseline(context)).result, red ? 'fail' : 'pass');

    assert.ok(wasPosted(context.stateDir, 'card 12 40 head'));
  });
}

test('a red baseline does not tell the owner of a commit another baseline records red while it waits for the state', async () => {
  github.failing.add('flutter test');
  const write = otherWriter({ stateDir: context.stateDir, file: join(context.stateDir, 'service.json') });
  const stateLock = stateClock((waits) => {
    if (waits === 1) write((data) => { data.baselineRed = SHA; });
  });

  assert.equal((await steps.baseline({ ...context, stateLock })).result, 'fail');

  assert.deepEqual(service.state.notices, []);
});
