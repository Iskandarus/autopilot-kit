import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readCases } from '../../../parallel/cases.mjs';
import { claudeCode } from '../../../runtime/claude-code/runtime.mjs';
import { TIERS, taskTier } from '../../../runtime/tiers.mjs';

const KIT = new URL('../../../../../', import.meta.url);
const shipped = (path) => readFileSync(fileURLToPath(new URL(path, KIT)), 'utf8').replace(/\r\n/g, '\n');
const SKILL = '.claude/skills/autopilot/SKILL.md';

test('TC-role-tier-06 task.md and bug.md offer the three tiers, say that Suggested model is still read, and read as no suggestion', () => {
  for (const path of ['.github/ISSUE_TEMPLATE/task.md', '.github/ISSUE_TEMPLATE/bug.md']) {
    const text = shipped(path);
    const section = text.slice(text.indexOf('## Suggested tier'));
    assert.ok(text.includes('## Suggested tier'), path);
    assert.ok(section.includes('<light|main|strong>'), path);
    assert.match(section, /Suggested model is still read/, path);
    assert.equal(taskTier({ body: text }), 'main', path);
  }
  assert.deepEqual(readCases(shipped('.github/ISSUE_TEMPLATE/task.md').replaceAll('<slug>', 'login')).cases, [{ id: 'TC-login-01', level: 'unit', struck: false }]);
});

test('TC-role-tier-06 the table of the skill names each tier with its model and effort, within its size', () => {
  const skill = shipped(SKILL);

  for (const tier of TIERS) {
    const { model, effort } = claudeCode.tiers[tier];
    assert.ok(skill.includes(`| Author, tier \`${tier}\` | \`${model}\` | \`${effort}\` |`), tier);
    assert.match(skill, new RegExp(`A row's tier follows its model:[^.]*\`${model}\` (is )?\`${tier}\``), tier);
  }
  assert.deepEqual(claudeCode.tiers, { light: { model: 'haiku', effort: 'low' }, main: { model: 'sonnet', effort: 'medium' }, strong: { model: 'opus', effort: 'high' } });
  const rows = skill.slice(skill.indexOf('| Agent | Model | Effort |'), skill.indexOf('### The light path')).split('\n').filter((line) => line.startsWith('| ')).slice(2);
  assert.ok(rows.length > TIERS.length);
  for (const row of rows) {
    const [, , model, effort] = row.split('|').map((cell) => cell.trim().replaceAll('`', ''));
    assert.ok(Object.values(claudeCode.tiers).some((tier) => tier.model === model && tier.effort === effort), row);
  }
  assert.ok(skill.includes('| `test-designer` | `sonnet` | `medium` |\n| `test-designer`, change to a path of `securityPaths` | `opus` | `high` |\n'));
  assert.ok(skill.includes('The tier of an author: `strong`'));
  assert.doesNotMatch(skill, /Author or `test-designer`/);
  assert.ok(Buffer.byteLength(readFileSync(fileURLToPath(new URL(SKILL, KIT)))) <= 49152);
});
