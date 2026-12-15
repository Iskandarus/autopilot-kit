import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { DEVICE_KINDS, KIND_GROUPS, TESTER_GROUPS } from '../../../config/devices/lists.mjs';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { testOnOptions } from '../../../parallel/fields/test-on.mjs';
import { qaGroups } from '../../../parallel/qa/folder.mjs';
import { browserConfig } from '../../browser/support.mjs';
import { OWN_ROOT, sandboxConfig, writeConfig } from '../support.mjs';

afterEach(() => useConfig(null));

const loaded = (raw) => {
  const { root } = mainFolder();
  writeConfig(root, raw);
  return loadConfig(root);
};

const refusal = (raw) => {
  try {
    loaded(raw);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.message;
  }
  return assert.fail('the configuration loaded');
};

const BODIES = { emulator: { kind: 'emulator', serial: 'emulator-5554' }, browser: { kind: 'browser', url: 'http://localhost:5173' }, none: { kind: 'none' } };

const withTesters = (kind, groups) => ({
  ...sandboxConfig(),
  deviceCheck: BODIES[kind],
  agents: Object.fromEntries(groups.map((group) => [`qa-${group}`, `Tests ${group}`])),
  testers: Object.fromEntries(groups.map((group) => [group, { agent: `qa-${group}`, description: `Tests ${group}` }])),
});

test('TC-device-lists-02 the groups, the Test on options and the qa keys follow the browser tester', () => {
  useConfig(loaded(sandboxConfig()));
  assert.deepEqual(qaGroups(), ['desktop', 'mobile']);
  assert.deepEqual(testOnOptions(), ['Desktop', 'Mobile', 'Both']);
  useConfig(loaded(browserConfig()));
  assert.deepEqual(qaGroups(), ['desktop', 'mobile', 'browser']);
  assert.deepEqual(testOnOptions(), ['Desktop', 'Mobile', 'Both', 'Browser']);
  for (const group of TESTER_GROUPS) assert.deepEqual(Object.keys(loaded({ ...sandboxConfig(), qa: { [group]: [] } }).qa), [group]);
  assert.match(refusal({ ...sandboxConfig(), qa: { tablet: [] } }), /qa/);
});

test('TC-device-lists-03 an unknown device check kind is refused naming every kind of the export', () => {
  const message = refusal({ ...sandboxConfig(), deviceCheck: { kind: 'chrome' } });
  assert.match(message, /deviceCheck\.kind/);
  for (const kind of DEVICE_KINDS) assert.ok(message.includes(kind), kind);
});

test('TC-device-lists-04 each tester group loads under the kinds that took it before and is refused under the others', () => {
  for (const kind of DEVICE_KINDS) {
    for (const group of TESTER_GROUPS) {
      const raw = withTesters(kind, [group]);
      if (group !== 'browser' || kind === 'browser') assert.deepEqual(Object.keys(loaded(raw).testers), [group], `${group} under ${kind}`);
      else assert.match(refusal(raw), /testers\.browser needs deviceCheck\.kind browser/);
    }
  }
  assert.ok(Object.values(KIND_GROUPS).every((groups) => groups.every((group) => TESTER_GROUPS.includes(group))));
});

test('TC-device-lists-06 this repository, the kit and the example configuration load with their testers, qa and device check', () => {
  const fromFile = (path) => {
    const { root } = mainFolder();
    writeConfig(root, readFileSync(path, 'utf8'));
    const { testers, qa, deviceCheck } = loadConfig(root);
    return { testers: Object.keys(testers), qa: Object.keys(qa), deviceCheck };
  };
  const emulator = { kind: 'emulator', serial: 'emulator-5554' };
  assert.deepEqual(fromFile(`${OWN_ROOT}../autopilot.config.json`), { testers: [], qa: [], deviceCheck: { kind: 'none' } });
  assert.deepEqual(fromFile(`${OWN_ROOT}autopilot.config.json`), { testers: ['desktop', 'mobile'], qa: ['desktop'], deviceCheck: emulator });
  assert.deepEqual(fromFile(new URL('../../browser/fixtures/example.autopilot.config.json', import.meta.url)), { testers: [], qa: ['desktop'], deviceCheck: emulator });
});
