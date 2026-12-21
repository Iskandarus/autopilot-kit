import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { sandboxConfig, writeConfig } from '../support.mjs';

const loaded = (sessionName) => {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), sessionName });
  return () => loadConfig(root);
};

const BAD = ['a"b', 'a%b', 'a^b', 'a&b', 'a|b', 'a<b', 'a>b', 'a!b', 'a\nb', 'a\tb', '', '   ', 'x'.repeat(65), 5, null];

test('a sessionName the command line or the app cannot carry is refused with the field named and the value not', () => {
  for (const value of BAD) {
    assert.throws(loaded(value), (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.message.startsWith('autopilot.config.json: sessionName '), error.message);
      if (typeof value === 'string' && /[ax]/.test(value)) assert.equal(error.message.includes(value), false);
      return true;
    });
  }
});

test('a sessionName of exactly 64 letters loads', () => {
  assert.equal(loaded('x'.repeat(64))().sessionName, 'x'.repeat(64));
});

test('a file with no sessionName loads with none', () => {
  const { root } = mainFolder();
  writeConfig(root, sandboxConfig());
  assert.equal(loadConfig(root).sessionName, null);
});
