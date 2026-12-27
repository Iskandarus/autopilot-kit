// The run journal and its event log, kept in <git-common-dir>/autopilot/ beside the logs.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git } from '../shell.mjs';
import { splitLegacyJournal, writeWhole } from './rotate.mjs';
import { STATE_HEADINGS, emptyTemplate, findSection, parseSections, renderSections, replaceTaskBlocks, setTaskLines, taskBlocksOf } from './sections.mjs';

const RUN_FILE = /^run-\d{4}-\d{2}-\d{2}-\d{4}\.md$/;
const RUNNING = 'Status: running';
const FINISHED = 'Status: finished';

const pad = (value) => String(value).padStart(2, '0');

export function runFolder(root) {
  return join(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], root), 'autopilot');
}

export const eventsPathOf = (journal) => journal.replace(/\.md$/, '.events.jsonl');

export function isFinished(path) {
  return readFileSync(path, 'utf8').split('\n', 1)[0].trim() === FINISHED;
}

export function currentJournal(root) {
  const folder = runFolder(root);
  if (!existsSync(folder)) return null;
  const open = readdirSync(folder).filter((name) => RUN_FILE.test(name)).sort().map((name) => join(folder, name)).filter((path) => !isFinished(path));
  return open.at(-1) ?? null;
}

function template(now) {
  return emptyTemplate(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`);
}

export function startJournal(root) {
  const existing = currentJournal(root);
  if (existing) {
    splitLegacyJournal(existing);
    return existing;
  }
  const now = new Date();
  const name = `run-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.md`;
  const folder = runFolder(root);
  mkdirSync(folder, { recursive: true });
  const path = join(folder, name);
  writeFileSync(path, template(now));
  return path;
}

export function markFinished(path) {
  const text = readFileSync(path, 'utf8');
  writeFileSync(path, text.replace(/^[^\n]*/, FINISHED));
}

export function writeTaskLines(journal, issue, taskLines) {
  const sections = parseSections(readFileSync(journal, 'utf8'));
  if (setTaskLines(sections, issue, taskLines)) writeWhole(journal, renderSections(sections));
}

const sectionsOf = (journal) => parseSections(readFileSync(journal, 'utf8'));

export const hasState = (journal) => findSection(sectionsOf(journal), STATE_HEADINGS) !== undefined;

/** The lines of every block of the task in State of the journal, none without a block. */
export const readTaskLines = (journal, issue) => taskBlocksOf(sectionsOf(journal), issue).flat();

/** Puts what `change` answers for the blocks of the task in State, each an array of lines, in their place, adding the block when it has none; writes nothing when they are the same. */
export function changeTaskBlocks(journal, issue, change) {
  const sections = sectionsOf(journal);
  const blocks = taskBlocksOf(sections, issue);
  const next = change(blocks);
  if (next.flat().join('\n') === blocks.flat().join('\n')) return;
  replaceTaskBlocks(sections, issue, next);
  writeWhole(journal, renderSections(sections));
}
