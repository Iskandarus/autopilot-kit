process.env.TZ = 'Asia/Tashkent';
import { cardWorld } from '../support.mjs';
import { PARENT } from '../../support.mjs';
import { readSkill } from '../../../../release/skill/layout/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const section = readSkill('references/steps/owner.md').split(/^(?=## )/m).find((part) => part.startsWith('## `plan <parent>'));

const pathsOf = (value, path = []) => (typeof value === 'string' ? [path.join('.')] : Object.entries(value).flatMap(([key, inner]) => pathsOf(inner, [...path, key])));

test('TC-plan-in-russian-06 the JSON example of steps/owner.md has exactly the keys the step asks for', async () => {
  const world = await cardWorld();
  try {
    const example = JSON.parse(/^```json\n([\s\S]+?)^```$/m.exec(section)[1]);
    const { reason } = await world.plan(String(PARENT), '--propose');
    const asked = /Missing: (.+)\.$/.exec(reason)[1].split(', ').filter((path) => !path.startsWith('tasks.502.'));

    assert.deepEqual(pathsOf(example), asked);
    assert.deepEqual(asked, ['title', 'plan.hash', 'plan.Implementation', 'plan.Limits', 'plan.Decisions', 'plan.Trade-offs', 'tasks.501.hash', 'tasks.501.title', 'tasks.501.doneWhen']);
  } finally {
    await world.service.close();
  }
});

test('TC-plan-in-russian-06 the same section names --ru-file and source and says the notices show the title of the parent in Russian, and SKILL.md keeps its limit', () => {
  assert.ok(section.includes('--ru-file <file>'));
  assert.ok(section.includes('carries `source`'));
  assert.ok(section.includes('First come the notices: the title of the parent in Russian at the head of each'));
  assert.ok(section.includes('translate the changed text again first and only then take its new hash from `source`'));
  assert.ok(Buffer.byteLength(readSkill('SKILL.md'), 'utf8') <= 49152);
});
