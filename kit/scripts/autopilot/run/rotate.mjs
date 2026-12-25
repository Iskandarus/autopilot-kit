// Rotates a run journal at a handoff and splits an old long one; whatever leaves the journal is appended to the history file.

import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readEvents } from '../analyze/read/journal.mjs';
import { keepInOpenItems, takeQuestions } from './handoff/keep-questions.mjs';
import { AGENT_ENDED } from '../shift/launch/passes.mjs';
import { STATE_HEADINGS, bodyOf, findSection, nameOf, parseSections, renderSections, setBody } from './sections.mjs';

export const historyPathOf = (journal) => journal.replace(/\.md$/, '.history.md');
const eventsOf = (journal) => journal.replace(/\.md$/, '.events.jsonl');

const LEGACY_SESSION = /^## Session\b/;
const SESSION_NUMBER = /^## Session (\d+)\s*$/gm;

function sessionNumber(history) {
  const text = existsSync(history) ? readFileSync(history, 'utf8') : '';
  return Math.max(0, ...[...text.matchAll(SESSION_NUMBER)].map((match) => Number(match[1]))) + 1;
}

function sessionBodies(history) {
  if (!existsSync(history)) return [];
  return readFileSync(history, 'utf8').split(/^## Session \d+\s*$/m).slice(1).map((part) => part.trim());
}

function appendSession(history, parts, { lastOnly }) {
  const body = parts.filter((part) => part.trim() !== '').join('\n\n');
  const bodies = sessionBodies(history);
  if (body === '' || (lastOnly ? bodies.at(-1) === body : bodies.includes(body))) return;
  const separator = existsSync(history) && readFileSync(history, 'utf8') !== '' ? '\n' : '';
  appendFileSync(history, `${separator}## Session ${sessionNumber(history)}\n\n${body}\n`);
}

export function writeWhole(path, text, rename = renameSync) {
  const temp = `${path}.tmp`;
  writeFileSync(temp, text);
  rename(temp, path);
}

function itemBlocks(lines) {
  const blocks = [];
  for (const line of lines) {
    if (/^- /.test(line) || blocks.length === 0 || !/^\s+\S/.test(line)) blocks.push([line]);
    else blocks.at(-1).push(line);
  }
  return blocks;
}

function dropDoneItems(open) {
  const kept = [];
  const dropped = [];
  for (const block of itemBlocks(open.lines)) (/^- \[[xX]\]/.test(block[0]) ? dropped : kept).push(...block);
  open.lines = kept;
  return dropped.join('\n');
}

function taskBlocks(lines) {
  const blocks = [{ issue: null, lines: [] }];
  for (const line of lines) {
    const heading = line.match(/^### (\d+)\b/);
    if (heading) blocks.push({ issue: Number(heading[1]), lines: [line] });
    else blocks.at(-1).lines.push(line);
  }
  return blocks;
}

function dropMergedTasks(state, merged) {
  const blocks = taskBlocks(state.lines);
  const gone = blocks.filter(({ issue }) => issue !== null && merged.has(issue));
  state.lines = blocks.filter((block) => !gone.includes(block)).flatMap((block) => block.lines);
  return gone.map(({ lines }) => lines.join('\n').trimEnd()).join('\n\n');
}

/** What a task may still log after its merge without going on: the merge itself again, and the end of an agent started before it. */
const AFTER_MERGE = ['merged', AGENT_ENDED];

function mergedIssues(journal) {
  const { events } = readEvents(eventsOf(journal));
  const lastMerge = new Map();
  events.forEach((event, at) => event.event === 'merged' && lastMerge.set(Number(event.issue), at));
  const touchedAfter = (issue) => events.some((event, at) => at > lastMerge.get(issue) && !AFTER_MERGE.includes(event.event) && Number(event.issue) === issue);
  return new Set([...lastMerge.keys()].filter((issue) => !touchedAfter(issue)));
}

export function rotateJournal(journal, rename = renameSync) {
  const sections = parseSections(readFileSync(journal, 'utf8'));
  const current = findSection(sections, ['This session']);
  if (!current || bodyOf(current) === '') return false;
  let previous = findSection(sections, ['Previous session']);
  if (!previous) {
    previous = { heading: '## Previous session', lines: [''] };
    sections.splice(sections.indexOf(current), 0, previous);
  }
  const open = findSection(sections, ['Open items']);
  const state = findSection(sections, STATE_HEADINGS);
  const doneItems = open ? dropDoneItems(open) : '';
  const mergedTasks = state ? dropMergedTasks(state, mergedIssues(journal)) : '';
  const history = historyPathOf(journal);
  const leaving = [bodyOf(previous), doneItems && `### Dropped open items\n\n${doneItems}`, mergedTasks].filter(Boolean).map(takeQuestions);
  keepInOpenItems(sections, leaving.flatMap(({ taken }) => taken));
  appendSession(history, leaving.map(({ rest }) => rest), { lastOnly: true });
  setBody(previous, bodyOf(current));
  setBody(current, '');
  writeWhole(journal, renderSections(sections), rename);
  return true;
}

export function splitLegacyJournal(journal, rename = renameSync) {
  const sections = parseSections(readFileSync(journal, 'utf8'));
  const legacy = sections.filter((section) => LEGACY_SESSION.test(section.heading ?? ''));
  if (legacy.length === 0) return false;
  const newest = legacy.at(-1);
  const history = historyPathOf(journal);
  const older = legacy.slice(0, -1).map((section) => ({ heading: nameOf(section), body: takeQuestions(bodyOf(section)) }));
  for (const { heading, body } of older) appendSession(history, [`Legacy heading: ${heading}`, body.rest], { lastOnly: false });
  const kept = sections.filter((section) => !legacy.includes(section) || section === newest);
  const current = findSection(kept, ['This session']);
  const converted = { heading: '## This session', lines: [''] };
  setBody(converted, [`Legacy heading: ${nameOf(newest)}`, bodyOf(newest), ...(current ? [bodyOf(current)] : [])].filter((part) => part !== '').join('\n\n'));
  keepInOpenItems(kept, older.flatMap(({ body }) => body.taken));
  const at = kept.indexOf(newest);
  kept.splice(at, 1, converted);
  if (current) kept.splice(kept.indexOf(current), 1);
  if (!findSection(kept, ['Previous session'])) kept.splice(kept.indexOf(converted), 0, { heading: '## Previous session', lines: [''] });
  writeWhole(journal, renderSections(kept), rename);
  return true;
}
