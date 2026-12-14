import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../../../config/load.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';

function loaded(extra) {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), ...extra });
  return loadConfig(root);
}

test('TC-tasks-at-once-01 a configuration with no tasks section has 3 tasks at once', () => {
  assert.deepEqual(loaded({}).tasks, { atOnce: 3 });
});

test('TC-tasks-at-once-01 a configuration that names 5 has 5 tasks at once', () => {
  assert.deepEqual(loaded({ tasks: { atOnce: 5 } }).tasks, { atOnce: 5 });
});

for (const value of [0, -1, 2.5, '3', true, null, {}]) {
  test(`TC-tasks-at-once-01 tasks.atOnce ${JSON.stringify(value)} is refused`, () => {
    assert.throws(() => loaded({ tasks: { atOnce: value } }), { message: 'autopilot.config.json: tasks.atOnce must be a whole number above 0.' });
  });
}

test('TC-tasks-at-once-01 an unknown key of tasks is refused', () => {
  assert.throws(() => loaded({ tasks: { limit: 3 } }), { message: 'autopilot.config.json: tasks.limit is not a field.' });
});

test('TC-tasks-at-once-01 a tasks section that is no object is refused', () => {
  assert.throws(() => loaded({ tasks: 3 }), { message: 'autopilot.config.json: tasks must be an object.' });
});
