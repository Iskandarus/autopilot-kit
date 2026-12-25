// Splits a journal into its "## " sections and puts it back together byte for byte; section bodies are replaced in place, never reordered.

export const HEADINGS = ['Open items', 'State', 'Previous session', 'This session'];
export const STATE_HEADINGS = ['State', 'Tasks in flight'];

const HEADING = /^## (.*?)\s*$/;

export function parseSections(text) {
  const sections = [{ heading: null, lines: [] }];
  for (const line of text.split('\n')) {
    if (HEADING.test(line)) sections.push({ heading: line, lines: [] });
    else sections.at(-1).lines.push(line);
  }
  return sections;
}

export function renderSections(sections) {
  return sections.map(({ heading, lines }) => (heading === null ? lines : [heading, ...lines]).join('\n')).join('\n');
}

export const nameOf = (section) => section.heading?.match(HEADING)[1] ?? null;

export const findSection = (sections, names) => sections.find((section) => names.includes(nameOf(section)));

export const bodyOf = (section) => section.lines.join('\n').trim();

export function setBody(section, body) {
  section.lines = body === '' ? [''] : ['', ...body.split('\n'), ''];
}

export function emptyTemplate(heading) {
  return ['Status: running', `# Autopilot run ${heading}`, '', ...HEADINGS.flatMap((name) => [`## ${name}`, ''])].join('\n');
}

function blockEnd(lines, start) {
  const next = lines.findIndex((line, index) => index > start && /^### /.test(line));
  return next === -1 ? lines.length : next;
}

const keyOf = (line) => line.match(/^- [\w-]+:/)?.[0] ?? line;

/** The index just past the last line of `lines` that holds text, or 0. */
export const endOfText = (lines) => lines.findLastIndex((line) => line.trim() !== '') + 1;

/** The heading of the task's `### <issue>` block among the lines of State, or -1. */
const headingOf = (lines, issue) => lines.findIndex((line) => line.match(/^### (\d+)\b/)?.[1] === String(issue));

function addBlock(lines, issue, taskLines) {
  lines.splice(endOfText(lines), Infinity, '', `### ${issue}`, '', ...taskLines, '');
}

/** The lines under the task's `### <issue>` heading of State, none without the block. */
export function taskLinesOf(sections, issue) {
  const lines = findSection(sections, STATE_HEADINGS)?.lines ?? [];
  const start = headingOf(lines, issue);
  return start === -1 ? [] : lines.slice(start + 1, blockEnd(lines, start));
}

/** Puts `next` in the place of the lines under the task's `### <issue>` heading of State, adding the block when it is missing. */
export function replaceTaskLines(sections, issue, next) {
  const { lines } = findSection(sections, STATE_HEADINGS);
  const start = headingOf(lines, issue);
  if (start === -1) addBlock(lines, issue, next);
  else lines.splice(start + 1, blockEnd(lines, start) - start - 1, ...next);
}

/** Sets each `- <key>: ...` line in the task's `### <issue>` block of State, adding the block when it is missing. */
export function setTaskLines(sections, issue, taskLines) {
  const state = findSection(sections, STATE_HEADINGS);
  if (!state) return false;
  const { lines } = state;
  const start = headingOf(lines, issue);
  if (start === -1) {
    addBlock(lines, issue, taskLines);
    return true;
  }
  for (const taskLine of taskLines) {
    const end = blockEnd(lines, start);
    const at = lines.findIndex((line, index) => index > start && index < end && line.startsWith(keyOf(taskLine)));
    let last = end - 1;
    while (last > start && lines[last].trim() === '') last -= 1;
    if (at === -1) lines.splice(last + 1, 0, taskLine);
    else lines[at] = taskLine;
  }
  return true;
}
