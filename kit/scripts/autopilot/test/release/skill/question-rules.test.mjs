import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILL_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '.claude', 'skills', 'autopilot');
const read = (...parts) => readFileSync(join(SKILL_FOLDER, ...parts), 'utf8');

function section(text, heading) {
  const start = text.indexOf(`## ${heading}`);
  assert.notEqual(start, -1, `${heading} section exists`);
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

test('TC-handoff-names-questions-05 the skill says where a question goes, what the closing message holds and what is not asked', () => {
  const skill = read('SKILL.md');
  assert.ok(skill.includes('ask --new'));
  assert.ok(skill.includes('- [ ] owner:'));

  const closing = section(read('references', 'batches.md'), 'The closing phase');
  assert.match(closing, /closing message holds what was done and, for each question in `openQuestions`[^.]*the issue number/);
  assert.match(closing, /holds no question of its own/);

  const questions = section(read('references', 'quality.md'), 'Questions for the owner');
  assert.match(questions, /what the decisions files leave to the team\. The Lead decides it and writes it down/);
  for (const kept of ['a release', 'money and accounts', "the owner's own files and machine", 'removing what has no other copy', 'a change of an agreed case', 'what the product does']) {
    assert.ok(questions.includes(kept), `names ${kept}`);
  }
  assert.match(questions, /`## Open items` holds work, never a question/);
});
