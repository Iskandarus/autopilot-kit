import { readSkill } from '../layout/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const HEADING = 'What goes to a subagent';

function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.notEqual(start, -1, `${heading} section exists`);
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

test('TC-lead-coordinates-01 the Tokens section hands research and long work to subagents and links the reference', () => {
  const tokens = section(readSkill('SKILL.md'), 'Tokens');
  const rule = tokens.split('\n').find((line) => line.startsWith('- **You coordinate.**'));
  assert.ok(rule, 'the rule is in Tokens');
  assert.match(rule, /Research and work that may take much time or context, the owner's and subagents' questions included, goes to a subagent/);
  assert.match(rule, /you keep its conclusion/);
  assert.ok(rule.includes(`see ${HEADING} in [references/quality.md](references/quality.md)`));
  section(readSkill('references/quality.md'), HEADING);
});

test('TC-lead-coordinates-02 the models table gives research by Explore sonnet on medium', () => {
  const rows = section(readSkill('SKILL.md'), 'Tokens').split('\n').filter((line) => line.startsWith('| `Explore`'));
  assert.deepEqual(rows.filter((row) => row.includes('research')), ['| `Explore`, research | `sonnet` | `medium` |']);
});

test('TC-lead-coordinates-03 the reference names Explore for research and a subagent hands its question back', () => {
  const text = section(readSkill('references/quality.md'), HEADING);
  assert.match(text, /Research that changes nothing[^\n]*`Explore`/);
  assert.match(text, /A subagent starts no agent/);
  assert.match(text, /hands the question back to you/);
  assert.doesNotMatch(text, /general-purpose/);
});
