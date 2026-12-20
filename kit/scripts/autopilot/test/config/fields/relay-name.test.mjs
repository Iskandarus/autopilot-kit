import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { sandboxConfig, writeConfig } from '../support.mjs';

const loaded = (relayName) => {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), relayName });
  return () => loadConfig(root);
};

const BAD = ['a"b', 'a%b', 'a^b', 'a&b', 'a|b', 'a<b', 'a>b', 'a!b', 'a\nb', 'a\tb', '', '   ', 'x'.repeat(65), 5];

test('TC-relay-name-02 a relayName the command line or the app cannot carry is refused with the field named and the value not', () => {
  for (const value of BAD) {
    assert.throws(loaded(value), (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.message.startsWith('autopilot.config.json: relayName '), error.message);
      if (typeof value === 'string' && /[ax]/.test(value)) assert.equal(error.message.includes(value), false);
      return true;
    });
  }
});

test('TC-relay-name-02 a relayName of exactly 64 letters loads', () => {
  assert.equal(loaded('x'.repeat(64))().sessionName, 'x'.repeat(64));
});

test('TC-relay-name-02 a file with no relayName loads with none', () => {
  const { root } = mainFolder();
  writeConfig(root, sandboxConfig());
  assert.equal(loadConfig(root).sessionName, null);
});
