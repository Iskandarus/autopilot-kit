import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optionsOf } from '../../../relay.mjs';

const REFUSED = [
  ['--lead-model'],
  ['--lead-model', '--batch', '3'],
  ['--lead-model', ''],
  ['--lead-model', 'a"b'],
  ['--lead-model', 'a%b'],
  ['--lead-model', 'a b'],
  ['--lead-model', 'x&y'],
  ['--lead-model', '-x'],
  ['--lead-model', '['],
];

test('TC-relay-lead-model-03 a missing or refused model alias stops the option parsing with one message', () => {
  for (const argv of REFUSED) {
    assert.throws(() => optionsOf(argv), { message: '--lead-model takes a model alias.' }, JSON.stringify(argv));
  }
});

test('TC-relay-lead-model-03 sonnet, opus, a full id and an alias with a context suffix are accepted as given', () => {
  for (const alias of ['sonnet', 'opus', 'claude-sonnet-5-5', 'sonnet[1m]']) {
    assert.equal(optionsOf(['--lead-model', alias]).leadModel, alias);
  }
});

test('TC-relay-lead-model-03 without the flag the model is unset and the other options are as before', () => {
  const options = optionsOf(['--batch', '2', '--interactive']);
  assert.equal(options.leadModel, null);
  assert.equal(options.batch, 2);
  assert.equal(options.interactive, true);
  assert.equal(options.stallMinutes, 30);
});

test('TC-relay-lead-model-03 the flag is read beside the other options in any order', () => {
  const options = optionsOf(['--quiet', '--lead-model', 'opus', '--batch', 'all']);
  assert.deepEqual([options.leadModel, options.batch, options.quiet], ['opus', null, true]);
});
