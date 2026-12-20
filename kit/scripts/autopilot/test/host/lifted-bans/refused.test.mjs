import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { start } from '../../../relay.mjs';
import { writeConfig } from '../../config/support.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { IDS } from '../../relay/ends/support.mjs';
import { relayHarness } from '../../relay/support.mjs';
import { withBans } from './support.mjs';

const NOT_LIFTABLE = (index) => `autopilot.config.json: liftedBans[${index}] is not a ban the kit can lift; it can lift "gh api".`;
const NOT_A_LIST = 'autopilot.config.json: liftedBans must be a list.';
const ITEMS = ['gh', 'GH API', 'gh api *', 'Bash(gh api *)', 'gh pr merge', 'git push main', '*', 5, null];

let previous;
let harness = null;

beforeEach(() => {
  previous = useConfig(null);
});

afterEach(async () => {
  useConfig(previous);
  await harness?.service.close();
  harness = null;
});

const loaded = (bans) => {
  const { root } = mainFolder();
  writeConfig(root, withBans(bans));
  return () => loadConfig(root);
};

const refusedWith = (message) => (error) => error instanceof ConfigError && error.message === message;

for (const item of ITEMS) {
  test(`TC-user-lifts-a-ban-03 ${JSON.stringify(item)} is refused with a line that names the field and what the kit can lift`, () => {
    assert.throws(loaded([item]), refusedWith(NOT_LIFTABLE(0)));
    assert.throws(loaded(['gh api', item]), refusedWith(NOT_LIFTABLE(1)));
  });
}

test('TC-user-lifts-a-ban-03 a nested list and the names of an object\'s own keys are refused too', () => {
  for (const item of [['gh api'], 'constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.throws(loaded([item]), refusedWith(NOT_LIFTABLE(0)));
});

test('TC-user-lifts-a-ban-03 a liftedBans that is not a list is refused with a line that names the field', () => {
  assert.throws(loaded('gh api'), refusedWith(NOT_A_LIST));
  assert.throws(loaded({ 'gh api': true }), refusedWith(NOT_A_LIST));
});

test('TC-user-lifts-a-ban-03 a repeated "gh api" loads once, and no field or [] loads as []', () => {
  assert.deepEqual(loaded(['gh api', 'gh api'])().liftedBans, ['gh api']);
  assert.deepEqual(loaded(['gh api'])().liftedBans, ['gh api']);
  assert.deepEqual(loaded([])().liftedBans, []);
  assert.deepEqual(loaded(undefined)().liftedBans, []);
});

const fakeProcess = () => {
  const reports = [];
  const codes = [];
  const exits = [];
  const host = { report: (message) => reports.push(message), setExitCode: (code) => codes.push(code), exit: (code) => exits.push(code) };
  return { host, reports, codes, exits };
};

for (const [bans, message] of [[['gh pr merge'], NOT_LIFTABLE(0)], ['gh api', NOT_A_LIST]]) {
  test(`TC-user-lifts-a-ban-03 the relay on liftedBans ${JSON.stringify(bans)} ends with exit code 2, that one report, no window and no service call`, async () => {
    harness = await relayHarness({ ids: IDS, windows: [] });
    writeConfig(harness.root, withBans(bans));
    const { host, reports, codes, exits } = fakeProcess();

    await start([], { root: harness.root, window: harness.host, interactive: true }, host);

    assert.deepEqual(reports, [message]);
    assert.deepEqual(codes, [2]);
    assert.deepEqual(exits, []);
    assert.equal(harness.host.opened.length, 0);
    assert.equal(harness.service.state.requests.length, 0);
  });
}
