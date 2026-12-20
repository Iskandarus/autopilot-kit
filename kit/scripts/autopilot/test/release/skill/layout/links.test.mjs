import { KIT_FOLDER, SKILL_FOLDER, readSkill, references, skillCopy } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';

const NAMED_BY_RELAY = 'references/session/lifted-bans.md';
const LINK = /\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g;
const SEE_HEADING = /\bsee ([A-Z][^()[\].;]*?) in \[[^\]]+\]\(([^)#\s]+)\)/g;

const headings = (text) => [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => heading);
const inReferences = (from, target) => {
  const path = posix.join(posix.dirname(from), target);
  return path.startsWith('references/') ? path : null;
};

function linkFindings(folder) {
  const files = references(folder);
  const skill = readSkill('SKILL.md', folder);
  const unlinked = files.filter((path) => path !== NAMED_BY_RELAY && !skill.includes(`](${path})`)).map((path) => `${path} is not linked from SKILL.md`);
  const broken = ['SKILL.md', ...files].flatMap((from) => {
    const text = readSkill(from, folder);
    const lost = [...text.matchAll(LINK)].map(([, target]) => inReferences(from, target)).filter((path) => path && !files.includes(path)).map((path) => `${from} links ${path}, which does not exist`);
    const headless = [...text.matchAll(SEE_HEADING)]
      .map(([, heading, target]) => ({ heading, path: inReferences(from, target) }))
      .filter(({ heading, path }) => files.includes(path) && !headings(readSkill(path, folder)).includes(heading))
      .map(({ heading, path }) => `${from} names the heading "${heading}", which ${path} does not have`);
    return [...lost, ...headless];
  });
  return [...unlinked, ...broken];
}

test('TC-skill-references-02 every reference is linked from SKILL.md, and every link and named heading exists', () => {
  assert.deepEqual(linkFindings(SKILL_FOLDER), []);
  assert.ok(readFileSync(join(KIT_FOLDER, 'docs/workflow/autopilot/relay.md'), 'utf8').includes(NAMED_BY_RELAY));
});

test('TC-skill-references-02 a planted reference with no link is reported by its path', () => {
  const copy = skillCopy();
  writeFileSync(join(copy, 'references/steps/lost.md'), '# Lost\n');
  assert.deepEqual(linkFindings(copy), ['references/steps/lost.md is not linked from SKILL.md']);
});

test('TC-skill-references-02 a planted link to a missing file and a planted missing heading are reported', () => {
  const copy = skillCopy();
  appendFileSync(join(copy, 'SKILL.md'), '\nRead [none](references/steps/none.md).\n');
  appendFileSync(join(copy, 'references/next/rows.md'), '\nIt is told (see No such part in [gates](../steps/gates.md)).\n');
  assert.deepEqual(linkFindings(copy), [
    'SKILL.md links references/steps/none.md, which does not exist',
    'references/next/rows.md names the heading "No such part", which references/steps/gates.md does not have',
  ]);
});
