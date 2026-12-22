import { KIT_FOLDER, SKILL_PATH } from './support.mjs';
import { TEMP } from '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkDescription } from '../../../description/checker/check.mjs';
import { PROFILE_FILE, kitTree } from '../../../description/checker/tree.mjs';

const HELD = `${SKILL_PATH}/SKILL.md`;
const tree = kitTree();

test('TC-ux-rules-skill-06 the description is true and names the skill with the parts of the roles', () => {
  const description = tree.profile();

  assert.deepEqual(checkDescription(description, tree), []);
  const entries = description.beyond.filter((part) => part.held === HELD);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].run, '/ux-rules');
  assert.ok([...entries[0].sentence].length <= 200);
  for (const word of ['ux-rules', 'test designer', 'author', 'reviewer', 'qa', 'references/roles.md']) assert.ok(entries[0].sentence.includes(word), word);
});

test('TC-ux-rules-skill-06 the check reports the skill when the manifest does not ship it', () => {
  const copy = mkdtempSync(join(TEMP, 'ux-kit-'));
  cpSync(KIT_FOLDER, join(copy, 'kit'), { recursive: true });
  cpSync(join(tree.root, PROFILE_FILE), join(copy, PROFILE_FILE));
  const manifest = readFileSync(join(tree.root, 'autopilot-kit.json'), 'utf8');
  writeFileSync(join(copy, 'autopilot-kit.json'), manifest.replace(`"${SKILL_PATH}/", `, ''));
  const at = tree.profile().beyond.findIndex((part) => part.held === HELD);

  assert.deepEqual(checkDescription(tree.profile(), kitTree(copy)), [`beyond[${at}]: ${HELD}: the manifest leaves it out of the kit`]);
});
