import { TEMP } from '../../../support/temp.mjs';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '..');
export const SKILL_PATH = '.claude/skills/ux-rules';
export const SKILL_FOLDER = join(KIT_FOLDER, SKILL_PATH);
export const PLATFORM_FILES = ['references/platforms/web.md', 'references/platforms/flutter.md'];
export const SKILL_FILES = ['SKILL.md', 'references/rules.md', 'references/roles.md', ...PLATFORM_FILES];

const PLATFORM_WORDS = ['web', 'browser', 'Flutter', 'Dart', 'Android', 'iOS', 'Windows', 'macOS', 'Linux', 'desktop', 'mobile'];
const POINTER = /references\/platforms\/[\w-]+\.md/;
const PARTS = ['Why', 'Bad', 'Check'];

export const readSkill = (path, folder = SKILL_FOLDER) => readFileSync(join(folder, path), 'utf8').replaceAll('\r\n', '\n');

export const ruleIds = (text) => text.match(/\bUX-\d+\b/g) ?? [];

export const sections = (text) => text.split(/^## /m).slice(1).map((section) => {
  const [heading, ...body] = section.split('\n');
  return { heading: heading.trim(), body: body.join('\n').trim() };
});

const partOf = (body, part) => new RegExp(`^${part}:(.*)$`, 'm').exec(body)?.[1].trim();

function fileFindings(file, ids, folder) {
  const text = readSkill(file, folder);
  const found = sections(text);
  const unknown = [...new Set(ruleIds(text))].filter((id) => !ids.includes(id)).map((id) => `${file}: ${id}: not a rule of SKILL.md`);
  return [...unknown, ...ids.flatMap((id) => {
    const own = found.filter((section) => section.heading === id);
    if (own.length !== 1) return [`${file}: ${id}: ${own.length} sections`];
    if (file === 'references/rules.md') return PARTS.filter((part) => !partOf(own[0].body, part)).map((part) => `${file}: ${id}: no ${part}`);
    return own[0].body ? [] : [`${file}: ${id}: empty`];
  })];
}

const platformFindings = (folder) => readSkill('SKILL.md', folder).split('\n')
  .filter((line) => !POINTER.test(line))
  .flatMap((line) => PLATFORM_WORDS.filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(line)).map((word) => `SKILL.md: ${word}`));

/** The findings of the skill under `folder`: rule IDs out of step between its files, and platforms named by SKILL.md. */
export function skillFindings(folder = SKILL_FOLDER) {
  const ids = [...new Set(ruleIds(readSkill('SKILL.md', folder)))];
  return [...['references/rules.md', ...PLATFORM_FILES].flatMap((file) => fileFindings(file, ids, folder)), ...platformFindings(folder)];
}

/** A temp copy of the skill where `change` rewrote the text of `file`. */
export function plantedSkill(file, change) {
  const copy = mkdtempSync(join(TEMP, 'ux-rules-'));
  cpSync(SKILL_FOLDER, copy, { recursive: true });
  writeFileSync(join(copy, file), change(readSkill(file, copy)));
  return copy;
}
