import { PLATFORM_FILES, plantedSkill, readSkill, ruleIds, sections, skillFindings } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const SKILL = readSkill('SKILL.md');
const ROLES_FILE = '.claude/skills/ux-rules/references/roles.md';
const RULES = [
  '- UX-01: Design the transitions between states, not a screen.',
  '- UX-02: Every view has the states none, one, many, loading and error.',
  '- UX-03: What a person looks at or is about to press does not move without their action.',
  '- UX-04: One main action.',
  '- UX-05: Errors say what happened and what to do.',
  '- UX-06: There is an undo.',
  '- UX-07: Entered data is never lost.',
];
const ROLES = [['test designer', 'Test designer'], ['author', 'Author'], ['reviewer', 'Reviewer'], ['qa', 'QA']];

test('TC-ux-rules-skill-01 SKILL.md has its frontmatter, at most 80 lines, each rule once and the project files', () => {
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(SKILL)[1];

  assert.match(frontmatter, /^name: ux-rules$/m);
  assert.match(frontmatter, /^description: \S/m);
  assert.doesNotMatch(frontmatter, /disable-model-invocation/);
  assert.ok(SKILL.trimEnd().split('\n').length <= 80);
  assert.deepEqual(SKILL.split('\n').filter((line) => ruleIds(line).length > 0), RULES);
  assert.match(SKILL, /For any other platform, find a way to check each rule, try it [^\n]*write it down in the project/);
  for (const path of ['docs/ux/profile.md', 'docs/ux/rules.md', 'docs/ux/platform.md']) assert.ok(SKILL.includes(path), path);
  assert.match(SKILL, /`not checked` with the reason/);
});

test('TC-ux-rules-skill-02 the reasons and each platform file have one full section per rule and no other rule', () => {
  assert.deepEqual(skillFindings(), []);
  const ids = [...new Set(ruleIds(SKILL))];
  assert.equal(ids.length, 7);
  for (const file of ['references/rules.md', ...PLATFORM_FILES]) {
    assert.deepEqual(sections(readSkill(file)).map((section) => section.heading).filter((heading) => heading.startsWith('UX-')), ids, file);
  }
});

const withoutSection = (id) => (text) => text.replace(new RegExp(`^## ${id}\\n[\\s\\S]*?(?=^## |$(?![\\s\\S]))`, 'm'), '');
const added = (line) => (text) => `${text}\n${line}\n`;

const FAULTS = [
  ['UX-06 removed from rules.md', 'references/rules.md', withoutSection('UX-06'), ['references/rules.md: UX-06: 0 sections']],
  ['UX-06 removed from web.md', 'references/platforms/web.md', withoutSection('UX-06'), ['references/platforms/web.md: UX-06: 0 sections']],
  ['UX-06 removed from flutter.md', 'references/platforms/flutter.md', withoutSection('UX-06'), ['references/platforms/flutter.md: UX-06: 0 sections']],
  ['a UX-08 line only in SKILL.md', 'SKILL.md', added('- UX-08: A new rule.'), ['references/rules.md', ...PLATFORM_FILES].map((file) => `${file}: UX-08: 0 sections`)],
  ['a platform named in the body', 'SKILL.md', added('Test it in Flutter.'), ['SKILL.md: Flutter']],
  ['a platform named in the description', 'SKILL.md', (text) => text.replace(/^description: /m, 'description: Android '), ['SKILL.md: Android']],
  ['a platform on a line that points to its file', 'SKILL.md', added('On the web read `references/platforms/web.md`.'), []],
];

for (const [name, file, change, findings] of FAULTS) {
  test(`TC-ux-rules-skill-03 the checks of a copy with ${name}`, () => {
    assert.deepEqual(skillFindings(plantedSkill(file, change)), findings);
  });
}

test('TC-ux-rules-skill-04 the table sends each role to its own section, and no section points to another', () => {
  const rows = SKILL.split('\n').filter((line) => line.startsWith('|')).slice(2);
  assert.deepEqual(rows, ROLES.map(([role, heading]) => `| ${role} | \`${ROLES_FILE}\`, section \`## ${heading}\` |`));
  const parts = sections(readSkill('references/roles.md'));
  assert.deepEqual(parts.map((part) => part.heading), ROLES.map(([, heading]) => heading));
  for (const { heading, body } of parts) {
    assert.ok(body, `${heading} is empty`);
    const pointed = ROLES.filter(([role, other]) => other !== heading && new RegExp(`\\b${role}\\b`, 'i').test(body));
    assert.deepEqual(pointed, [], `${heading} names another role`);
  }
});
