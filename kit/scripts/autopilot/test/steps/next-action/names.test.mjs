import { readSkill } from '../../release/skill/layout/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS } from '../../../parallel/rows/action/names.mjs';

test('references/next/actions.md lists every name the code exports with what it asks, and SKILL.md links it', () => {
  const listed = [...readSkill('references/next/actions.md').matchAll(/^- `([a-z]+)`: \S/gm)].map(([, name]) => name);
  assert.deepEqual(listed.toSorted(), ACTIONS.toSorted());
  assert.ok(readSkill('SKILL.md').includes('](references/next/actions.md)'));
});
