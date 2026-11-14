import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { relayHarness } from '../relay/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { BRANCH, ISSUE, PR, contextOf, serviceWithRow } from './support.mjs';

const MOVES_THE_FOLDER = /^git (switch|pull|branch -D)/;
const CHECKS = /^(flutter|dart|node)/;

let service;

afterEach(() => service.close());

async function leftOnTaskBranch(github, context) {
  assert.equal((await steps.begin(context, [String(ISSUE), BRANCH, '--here'])).ok, true);
  github.commands.length = 0;
}

async function arrange() {
  service = await serviceWithRow('todo');
  const github = fakeGitHub({ board: { [ISSUE]: 'Todo' } });
  const context = contextOf(service);
  await leftOnTaskBranch(github, context);
  return { github, context };
}

function assertRefused(reason, github) {
  assert.match(reason, /ops\/demo-here/);
  assert.match(reason, /issue 42/);
  assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
}

test('TC-solo-main-folder-03 start in an editor chat refuses while the main folder is on a chat\'s task branch, and takes no lock', async () => {
  const { github, context } = await arrange();

  const result = await steps.start(context);

  assert.equal(result.ok, false);
  assertRefused(result.reason, github);
  assert.equal(existsSync(join(context.stateDir, 'lock.json')), false);
});

test('TC-solo-main-folder-03 the relay logs refused and exits 0 with no session and no lock while the main folder is on a chat\'s task branch', async () => {
  const harness = await relayHarness({ sessions: [] });
  service = harness.service;
  await leftOnTaskBranch(harness.github, contextOf(service, { root: harness.root, stateDir: harness.stateDir }));
  const logged = [];

  const code = await harness.start({ log: (entry) => logged.push(entry) });

  assert.equal(code, 0);
  assert.deepEqual(logged.map(({ event }) => event), ['refused']);
  assertRefused(logged[0].reason, harness.github);
  assert.equal(harness.calls().length, 0);
  assert.equal(existsSync(join(harness.stateDir, 'lock.json')), false);
});

test('TC-solo-main-folder-03 baseline refuses and runs no check while the main folder is on a chat\'s task branch', async () => {
  const { github, context } = await arrange();

  const result = await steps.baseline(context);

  assert.equal(result.ok, false);
  assert.equal(result.result, 'refused');
  assertRefused(result.reason, github);
  assert.deepEqual(github.commands.filter((line) => CHECKS.test(line)), []);
});

test('TC-solo-main-folder-03 next stops now and leaves a pending merge unacknowledged while the main folder is on a chat\'s task branch', async () => {
  const { github, context } = await arrange();
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: { ok: true, sha: 'abc1234' } });

  const result = await steps.next(context);

  assert.equal(result.ok, false);
  assert.equal(result.stop, 'now');
  assertRefused(result.reason, github);
  assert.deepEqual(service.state.events.map(({ acked }) => acked), [false]);
});
