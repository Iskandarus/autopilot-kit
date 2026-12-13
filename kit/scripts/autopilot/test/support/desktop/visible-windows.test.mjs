import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countOwnedBy } from './visible-windows.mjs';

test('a listing with no window at all is an error that says the windows cannot be listed', () => {
  assert.throws(() => countOwnedBy('', 100), /the windows of this session cannot be listed/);
  assert.throws(() => countOwnedBy('\r\n', 100), /the windows of this session cannot be listed/);
});

test('a listing with windows counts only those of the pid, and 0 when others have them', () => {
  assert.equal(countOwnedBy('100\r\n200\r\n100\r\n', 100), 2);
  assert.equal(countOwnedBy('200\r\n300\r\n', 100), 0);
});
