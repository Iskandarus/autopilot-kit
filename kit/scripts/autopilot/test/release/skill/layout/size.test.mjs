import { readSkill } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LIMIT = 49152;

function sizeFindings(text) {
  const size = Buffer.byteLength(text.replaceAll('\r\n', '\n'), 'utf8');
  return size > LIMIT ? [`SKILL.md has ${size} bytes, the limit is ${LIMIT}: move the detail to references/`] : [];
}

test('TC-skill-references-01 SKILL.md has at most 49152 bytes', () => {
  assert.deepEqual(sizeFindings(readSkill('SKILL.md')), []);
});

test('TC-skill-references-01 a text of 49152 bytes passes and one of 49153 is reported with its size, the limit and the way out', () => {
  assert.deepEqual(sizeFindings('x'.repeat(49152)), []);
  assert.deepEqual(sizeFindings(`${'x'.repeat(49151)}\r\n`), []);
  assert.deepEqual(sizeFindings(`${'x'.repeat(49151)}\u0436`), ['SKILL.md has 49153 bytes, the limit is 49152: move the detail to references/']);
});
