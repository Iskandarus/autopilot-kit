// The folder of the owner's lasting decisions, one file per role, and the one-time move of the old single file.

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../config/active.mjs';
import { LEAD_DECISIONS } from '../../config/load.mjs';
import { runFolder } from '../journal.mjs';

export const decisionRoles = () => config().decisionFiles;

export const decisionsFolderOf = (root) => join(runFolder(root), 'decisions');
export const decisionsPathOf = (root, role = 'common') => join(decisionsFolderOf(root), `${role}.md`);

export function ensureDecisions(root, role = 'common') {
  const path = decisionsPathOf(root, role);
  if (!existsSync(path)) {
    mkdirSync(decisionsFolderOf(root), { recursive: true });
    writeFileSync(path, '');
  }
  return path;
}

export const allDecisionTexts = (root) => {
  const folder = decisionsFolderOf(root);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.md')).sort().map((name) => readFileSync(join(folder, name), 'utf8'));
};

export function moveOldDecisions(root) {
  const old = join(runFolder(root), 'decisions.md');
  if (!existsSync(old)) return null;
  const common = decisionsPathOf(root);
  if (existsSync(common) && readFileSync(common, 'utf8') !== '') return 'decisions.md was left as it is: decisions/common.md already has content. Sort its entries into the files by hand, then delete it.';
  mkdirSync(decisionsFolderOf(root), { recursive: true });
  renameSync(old, common);
  return 'decisions.md was moved into decisions/common.md; move its entries between the files by hand.';
}

export function prepareDecisions(root) {
  const note = moveOldDecisions(root);
  const paths = LEAD_DECISIONS.map((role) => ensureDecisions(root, role));
  return { paths, ...(note ? { note } : {}) };
}
