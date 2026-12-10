// The archive of a decisions folder: entries that no longer fit move there, appended, and are never deleted or edited.

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { endOf, entrySpans } from './entries.mjs';
import { decisionsFolderOf } from './files.mjs';

export const archiveFolderOf = (root) => join(decisionsFolderOf(root), 'archive');
export const archivePathOf = (root, role) => join(archiveFolderOf(root), `${role}.md`);

export const archiveTexts = (root) => {
  const folder = archiveFolderOf(root);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith('.md')).sort().map((name) => readFileSync(join(folder, name), 'utf8'));
};

const pad = (value) => String(value).padStart(2, '0');

export function today() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function cutOldest(text, count) {
  if (count === 0) return { moved: '', rest: text };
  const spans = entrySpans(text);
  const from = spans[0].start;
  const to = count < spans.length ? spans[count].start : endOf(spans.at(-1), text);
  return { moved: text.slice(from, to), rest: text.slice(0, from) + text.slice(to) };
}

export function appendToArchive(root, role, moved, heading = `Moved ${today()}`) {
  const path = archivePathOf(root, role);
  mkdirSync(archiveFolderOf(root), { recursive: true });
  const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const lead = old === '' || old.endsWith('\n') ? '' : '\n';
  appendFileSync(path, `${lead}## ${heading}\n${moved.endsWith('\n') ? moved : `${moved}\n`}`);
  return path;
}
