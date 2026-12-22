import { KIT_FOLDER, SKILL_FOLDER, readSkill, references, skillCopy } from './support.mjs';
import { INLINE_LINK, installed, targetOf, unheldLinks } from './shipped.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';

const NAMED_BY_HOST = 'references/session/lifted-bans.md';
const SEE_HEADING = /\bsee ([A-Z][^()[\].;]*?) in \[[^\]]+\]\(([^)#\s]+)\)/g;

const headings = (text) => [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => heading);
const inReferences = (from, target) => {
  const path = posix.join(posix.dirname(from), target);
  return path.startsWith('references/') ? path : null;
};

function linkFindings(folder) {
  const files = references(folder);
  const skill = readSkill('SKILL.md', folder);
  const unlinked = files.filter((path) => path !== NAMED_BY_HOST && !skill.includes(`](${path})`)).map((path) => `${path} is not linked from SKILL.md`);
  const broken = ['SKILL.md', ...files].flatMap((from) => {
    const text = readSkill(from, folder);
    const lost = [...text.matchAll(INLINE_LINK)].map(targetOf).filter(Boolean).map((target) => inReferences(from, target)).filter((path) => path && !files.includes(path)).map((path) => `${from} links ${path}, which does not exist`);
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
  assert.ok(readFileSync(join(KIT_FOLDER, 'docs/workflow/autopilot/host.md'), 'utf8').includes(NAMED_BY_HOST));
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

test('TC-shipped-links-resolve-01 every relative link of the shipped texts opens a kit file, a seed or a folder that holds one', () => {
  const { shipped, texts } = installed();
  assert.ok(texts.length > 0);
  assert.deepEqual(unheldLinks(texts, shipped), []);
});

test('TC-shipped-links-resolve-02 a shipped text linking to a file the kit does not install is named with its line and path', () => {
  const { shipped } = installed();
  const text = '# Releases\n\nA release plan needs no agreement.\nSee [auto-merge.md](../../../../docs/workflow/autopilot/auto-merge.md).\n';
  assert.deepEqual(unheldLinks([{ path: '.claude/skills/autopilot/references/releases.md', text }], shipped), [
    '.claude/skills/autopilot/references/releases.md:4 links docs/workflow/autopilot/auto-merge.md, which the kit does not install',
  ]);
});

const SKILL_TEXT = '.claude/skills/autopilot/SKILL.md';
const RELEASES = '.claude/skills/autopilot/references/releases.md';
const SHIPPED = new Set([RELEASES]);

test('TC-shipped-links-resolve-01 folder links ending in a slash open the folder that holds a shipped file', () => {
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text: '[a](references/)\n[a](./)\n' }], SHIPPED), []);
});

test('TC-shipped-links-resolve-01 angle-bracket, titled, fragment, scheme and fragment-only links, and links in code, are not reported', () => {
  const text = [
    '[a](<references/releases.md>)',
    '[a](references/releases.md "Title")',
    '[a](references/releases.md#plan)',
    '[a](#top)',
    '[a](https://example.com/x.md)',
    '`[a](references/none.md)`',
    '```',
    '[a](references/none.md)',
    '```',
  ].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), []);
});

test('TC-shipped-links-resolve-02 a broken link in the angle, titled, reference, HTML and image forms is named with its line', () => {
  const text = [
    '[a](references/none.md "T")',
    '[a](<no ne.md>)',
    '[a]: references/none.md',
    '<a href="references/none.md">x</a>',
    '<img src="x.png">',
    '[a](<references/releases.md>)',
  ].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), [
    '.claude/skills/autopilot/SKILL.md:1 links .claude/skills/autopilot/references/none.md, which the kit does not install',
    '.claude/skills/autopilot/SKILL.md:2 links .claude/skills/autopilot/no ne.md, which the kit does not install',
    '.claude/skills/autopilot/SKILL.md:3 links .claude/skills/autopilot/references/none.md, which the kit does not install',
    '.claude/skills/autopilot/SKILL.md:4 links .claude/skills/autopilot/references/none.md, which the kit does not install',
    '.claude/skills/autopilot/SKILL.md:5 links .claude/skills/autopilot/x.png, which the kit does not install',
  ]);
});

test('TC-shipped-links-resolve-02 a link whose target starts with a slash is named as an absolute path', () => {
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text: '[a](/references/releases.md)\n' }], SHIPPED), [
    '.claude/skills/autopilot/SKILL.md:1 links /references/releases.md, an absolute path no project has',
  ]);
});

const BAD_LINK = '[a](bad.md)';
const BAD_TARGET = '.claude/skills/autopilot/bad.md';

test('TC-shipped-links-resolve-01 a four-backtick fence holding an inner three-backtick pair with a broken link between them reports nothing', () => {
  const text = ['````', '```', BAD_LINK, '```', '````', ''].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), []);
});

test('TC-shipped-links-resolve-02 a broken link after a tilde fence closed by a line of three backticks is named with its line', () => {
  const text = ['~~~', '```', '~~~', BAD_LINK, ''].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), [`${SKILL_TEXT}:4 links ${BAD_TARGET}, which the kit does not install`]);
});

test('TC-shipped-links-resolve-02 a broken link after a four-backtick fence with an inner three-backtick line is named with its line', () => {
  const text = ['````', '```', '````', BAD_LINK, ''].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), [`${SKILL_TEXT}:4 links ${BAD_TARGET}, which the kit does not install`]);
});

test('TC-shipped-links-resolve-02 a line that starts with an inline span of three backticks opens no fence, so a broken link after it is named', () => {
  const text = ['```x``` text', BAD_LINK, ''].join('\n');
  assert.deepEqual(unheldLinks([{ path: SKILL_TEXT, text }], SHIPPED), [`${SKILL_TEXT}:2 links ${BAD_TARGET}, which the kit does not install`]);
});
