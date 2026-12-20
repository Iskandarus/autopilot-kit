import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { writeConfig } from '../../config/support.mjs';
import { withBans } from './support.mjs';

const NOT_LIFTABLE = (index) => `autopilot.config.json: liftedBans[${index}] is not a ban the kit can lift; it can lift "gh api".`;
const NOT_A_LIST = 'autopilot.config.json: liftedBans must be a list.';
const ITEMS = ['gh', 'GH API', 'gh api *', 'Bash(gh api *)', 'gh pr merge', 'git push main', '*', 5, null];

let previous;

beforeEach(() => {
  previous = useConfig(null);
});

afterEach(() => useConfig(previous));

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
