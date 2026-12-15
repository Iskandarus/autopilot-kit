import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BOTH_TEST_ON, DEVICE_KINDS, KIND_GROUPS, TESTER_GROUPS, TEST_ON_BY_GROUP } from '../../../config/devices/lists.mjs';

const READERS = ['config/load.mjs', 'config/rules.mjs', 'parallel/qa/folder.mjs', 'parallel/testing/groups.mjs', 'parallel/fields/test-on.mjs'];

test('TC-device-lists-01 the lists module exports the groups, the kinds, the group each kind serves and the Test on values', () => {
  assert.deepEqual(TESTER_GROUPS, ['desktop', 'mobile', 'browser']);
  assert.deepEqual(DEVICE_KINDS, ['emulator', 'browser', 'none']);
  assert.deepEqual(KIND_GROUPS, { emulator: ['mobile'], browser: ['browser'], none: [] });
  assert.deepEqual(TEST_ON_BY_GROUP, { desktop: 'Desktop', mobile: 'Mobile', browser: 'Browser' });
  assert.equal(BOTH_TEST_ON, 'Both');
});

test('TC-device-lists-05 the lists agree with each other', () => {
  assert.deepEqual(Object.keys(KIND_GROUPS), DEVICE_KINDS);
  const served = Object.values(KIND_GROUPS).flat();
  assert.ok(served.every((group) => TESTER_GROUPS.includes(group)));
  assert.equal(new Set(served).size, served.length);
  assert.deepEqual(Object.keys(TEST_ON_BY_GROUP), TESTER_GROUPS);
});

test('TC-device-lists-05 none of the five modules that read the lists types a group or a kind as a quoted string', () => {
  for (const file of READERS) {
    const source = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
    assert.deepEqual(source.match(/(['"`])(desktop|mobile|browser|emulator)\1/g) ?? [], [], file);
  }
});
