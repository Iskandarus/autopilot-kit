// Keeps the list of one-platform tests true: every test file that skips by platform, by .git or by a live variable is a row of the list, and every row names a file and a title that exist.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SKIP_WORD = /\bskip\b/;
const CONTEXT_SKIP = /\b(?:context|t)\.skip\(/;
const PLATFORM = /process\.platform|\bplatform\(\)|['"](?:win32|linux|darwin)['"]|\bisWindows\b|\bonWindows\b|\bonlyWindows\b|\bWINDOWS\b|\bhasGit\b|\bskipWithoutGit\b|\bNO_GIT_REASON\b|\bKIT_HAS_V1\b|AUTOPILOT_LIVE/;
const PLATFORM_VALUE = /[,[]\s*process\.platform\s*[!=]==\s*'\w+'\s*\]/;
const SKIP_CONSTANT = /\bskip:\s*!*\s*([A-Za-z_$][\w$]*)/;
const SKIPPED_WHEN = ['off Windows', 'on Windows', 'no .git', 'no live variable'];
const COLUMNS = 4;

const definitionOf = (lines, name) => lines.find((line) => new RegExp(`\\b(?:const|let|var)\\s+${name}\\b`).test(line));

const lineSkipsByPlatform = (line, lines) => {
  if (CONTEXT_SKIP.test(line)) return true;
  if (SKIP_WORD.test(line) && PLATFORM.test(line)) return true;
  if (PLATFORM_VALUE.test(line)) return true;
  const named = SKIP_CONSTANT.exec(line)?.[1];
  const definition = named && definitionOf(lines, named);
  return Boolean(definition) && PLATFORM.test(definition);
};

export const skipsByPlatform = (text) => text.split('\n').some((line, _, lines) => lineSkipsByPlatform(line, lines));

/** The `*.test.mjs` files under `folder`, as paths relative to `root` with forward slashes. */
export function testFilesUnder(root, folder) {
  return readdirSync(join(root, folder), { recursive: true })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.test.mjs') && statSync(join(root, folder, path)).isFile())
    .map((path) => `${folder}/${path}`)
    .sort();
}

/** The rows of the list as `{ file, title, when, reason }`; a row with other than 4 cells is read with what it has and fails in `problems`. */
export function rowsOf(markdown) {
  return markdown.split('\n').filter((line) => /^\|\s*`/.test(line)).map((line) => {
    const cells = line.replace(/^\||\|\s*$/g, '').split('|').map((cell) => cell.trim());
    const unquote = (cell = '') => cell.replace(/^`|`$/g, '');
    return { file: unquote(cells[0]), title: unquote(cells[1]), when: cells[2] ?? '', reason: cells[3] ?? '', cells: cells.length };
  });
}

/** The findings of the check as sentences; none means the list and the test files agree. */
export function problems(root, files, markdown) {
  const rows = rowsOf(markdown);
  const listed = new Set(rows.map(({ file }) => file));
  const found = [];
  for (const row of rows) {
    if (row.cells !== COLUMNS) found.push(`the row of ${row.file} has ${row.cells} columns, not ${COLUMNS}`);
    if (!SKIPPED_WHEN.includes(row.when)) found.push(`the row of ${row.file} says "${row.when}" for when it is skipped`);
    if (!row.reason) found.push(`the row of ${row.file} gives no reason`);
    if (!files.includes(row.file)) {
      found.push(`the row of ${row.file} names a file that is not a test file`);
      continue;
    }
    const text = readFileSync(join(root, row.file), 'utf8');
    if (!text.includes(row.title)) found.push(`the row of ${row.file} names a title not in the file: ${row.title}`);
    if (!skipsByPlatform(text)) found.push(`the row of ${row.file} lists a file with no platform skip left: take the row out of pc-only-tests.md`);
  }
  for (const file of files) {
    if (!listed.has(file) && skipsByPlatform(readFileSync(join(root, file), 'utf8'))) found.push(`${file} skips by platform and is not in the list: add a row to pc-only-tests.md, or take the skip out`);
  }
  return found;
}
