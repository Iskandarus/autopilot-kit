// Keeps the unticked `owner:` lines of text that leaves the journal: they go to the end of Open items, once.

import { findSection } from '../sections.mjs';
import { isUnaskedLine } from './unasked.mjs';

const OPEN_ITEMS = ['Open items'];

/** Takes the unticked `owner:` lines out of `text` and returns the rest and the lines taken. */
export function takeQuestions(text) {
  const taken = [];
  const rest = text.split('\n').filter((line) => (isUnaskedLine(line) ? taken.push(line.trim()) && false : true));
  return { rest: taken.length === 0 ? text : rest.join('\n').trim(), taken };
}

/** Appends the lines to Open items, creating it when missing, and skips one that is there already. */
export function keepInOpenItems(sections, lines) {
  if (lines.length === 0) return;
  let open = findSection(sections, OPEN_ITEMS);
  if (!open) {
    open = { heading: '## Open items', lines: [''] };
    sections.splice(1, 0, open);
  }
  for (const line of lines) {
    if (open.lines.some((existing) => existing.trim().toLowerCase() === line.toLowerCase())) continue;
    let last = open.lines.length;
    while (last > 0 && open.lines[last - 1].trim() === '') last -= 1;
    open.lines.splice(last, 0, line);
    if (last === 0) open.lines.unshift('');
  }
}
