import { TEMP } from '../../support.mjs';
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '..');
export const SKILL_FOLDER = join(KIT_FOLDER, '.claude', 'skills', 'autopilot');

export const readSkill = (path, folder = SKILL_FOLDER) => readFileSync(join(folder, path), 'utf8').replaceAll('\r\n', '\n');

/** The paths of the Markdown files under `references/`, as SKILL.md links them. */
export function references(folder = SKILL_FOLDER) {
  return readdirSync(join(folder, 'references'), { recursive: true })
    .filter((path) => path.endsWith('.md'))
    .map((path) => `references/${path.replaceAll('\\', '/')}`)
    .sort();
}

export function skillCopy() {
  const copy = join(mkdtempSync(join(TEMP, 'skill-layout-')), 'autopilot');
  cpSync(SKILL_FOLDER, copy, { recursive: true });
  return copy;
}
