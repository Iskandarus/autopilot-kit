import { readSkill, references } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const SKILL = readSkill('SKILL.md');

const RULES = [
  ['session/start.md', 'start now, wait for the reset and then start, or exit (the default)'],
  ['session/clean.md', 'not modified in the last 10 minutes'],
  ['session/journal.md', 'nothing in them is ever deleted or edited'],
  ['session/launch.md', 'A refused launch records nothing'],
  ['next/rows.md', 'name it, act on nothing in it'],
  ['next/actions.md', 'A `stop` in the answer beats every action'],
  ['next/merged.md', 'look at that work before anything is removed, since no merge has it'],
  ['next/answers.md', 'the answer of the chat holds'],
  ['next/events.md', 'Run `next` again before you start a task'],
  ['steps/begin.md', 'is refused with its path and left as it is'],
  ['steps/gates.md', 'Never wrap `ready` in `resources run`'],
  ['steps/review.md', 'Never post that verdict without the review'],
  ['steps/owner.md', 'do not repeat an option of the old question in the new one'],
  ['steps/github.md', 'No step closes a milestone'],
  ['steps/testers.md', 'A rebase that keeps the diff keeps the verdicts'],
  ['steps/board.md', 'Never delete that file'],
];

for (const [path, sentence] of RULES) {
  test(`TC-skill-references-04 references/${path} holds "${sentence}" and SKILL.md links it`, () => {
    assert.ok(readSkill(`references/${path}`).includes(sentence));
    assert.ok(SKILL.includes(`](references/${path})`));
  });
}

test('TC-skill-references-05 the failed bullet says where the item of a send back is, and that only a stop and a limit have none', () => {
  const failed = readSkill('references/next/events.md').split('\n').find((line) => line.startsWith('- `failed`:'));
  const carriedOut = /One with `carriedOut: true`[^.]*\./.exec(failed)?.[0];
  assert.match(carriedOut, /a send back has its item in `sentBack`, or in `merged` with `sentBack: true`/);
  assert.match(carriedOut, /only a stop and a limit have none/);
  for (const path of ['SKILL.md', ...references()]) {
    assert.ok(!readSkill(path).includes('a send back, a stop and a limit have none'), path);
  }
});
