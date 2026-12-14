import { test } from 'node:test';
import assert from 'node:assert/strict';
import { characterFindings } from '../characters.mjs';

const REPO_OPTIONS = { maxCodePoint: 126, rejectControl: true, permittedControls: '\t\r\n' };

test('TC-form-control-characters-02 lets tab, LF and CR through a text file', () => {
  assert.deepEqual(characterFindings('lib/sample.dart', 'a\tb\nc\r\nd\n', REPO_OPTIONS), []);
});

test('refuses DEL in a text file', () => {
  assert.deepEqual(characterFindings('a.txt', 'a\x7fb', REPO_OPTIONS), ['a.txt:1:2 U+007F (control character)']);
});
