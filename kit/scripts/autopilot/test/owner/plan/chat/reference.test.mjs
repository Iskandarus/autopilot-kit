import { KIT_FOLDER, readSkill } from '../../../release/skill/layout/support.mjs';
import { real } from '../../../description/support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const FORM = '--agreed-in-chat --ru-file <file>';
const section = readSkill('references/steps/owner.md').split(/^(?=## )/m).find((part) => part.startsWith('## `plan <parent>'));
const kitText = (...path) => readFileSync(join(KIT_FOLDER, ...path), 'utf8');

const PLACES = {
  'steps/owner.md': section,
  'SKILL.md': readSkill('SKILL.md').split('\n').find((line) => line.startsWith('| `plan ')),
  'auto-merge.md': kitText('docs', 'workflow', 'autopilot', 'auto-merge.md'),
  'the header of skill.mjs': kitText('scripts', 'autopilot', 'skill.mjs').split('\n').find((line) => line.includes('skill.mjs plan ')),
  'the description of the kit': real().beyond.find(({ name }) => name === 'Feature plan agreed in the chat').run,
};

for (const [place, held] of Object.entries(PLACES)) {
  test(`${place} names the agreement in the chat with its file`, () => {
    assert.ok(held.includes(FORM), held);
  });
}

test('steps/owner.md says when to write the file, what a refusal over it means, and the limit of a word after a closing fence', () => {
  assert.ok(section.includes('before asking the owner to agree in the chat'));
  assert.ok(section.includes('A refusal over the file means the agreement is not recorded yet: put the file right and call again at once.'));
  const limits = section.split('\n').filter((line) => line.startsWith('Known limit: a word written right after a closing fence, alone on its line'));
  assert.equal(limits.length, 1);
  assert.ok(limits[0].includes('can be missing in the bot when the block is split over two notices'));
});
