// The test cases an issue lists, and which of them have a test in the committed tree.

import { config } from '../config/active.mjs';
import { matchesPattern, patternRoot } from '../config/patterns.mjs';
import { run } from '../shell.mjs';

const HEADING = /^##\s+Test cases\s*$/im;
const NEXT_HEADING = /^##\s/m;
const NONE_LINE = /^None \(/m;
const CASE_ID = /^TC-[A-Za-z0-9-]+$/;
const CHECKED_LEVELS = new Set(['unit', 'integration']);
const CASE_RUN_TOKEN = 'TC-[A-Za-z0-9-]+';
const RUST_FUNCTION = '^\\s*(?:#\\[[^\\]]*\\]\\s*)*(?:pub(?:\\s*\\([^)]*\\))?\\s+)?(?:async\\s+)?fn\\s+';
const DECLARING_CALL = '(?:\\w*[tT]ests?|test\\w*|group)\\s*(?:<[^>()]*>)?\\s*\\(\\s*';

export function readCases(body) {
  const start = HEADING.exec(body ?? '');
  if (!start) return { found: false, none: false, cases: [] };
  const rest = body.slice(start.index + start[0].length);
  const end = NEXT_HEADING.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest;
  const cases = [];
  for (const line of section.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const [id = '', , level = ''] = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    const struck = id.startsWith('~~') && id.endsWith('~~');
    const bare = id.replace(/^~~|~~$/g, '').replace(/`/g, '').trim();
    if (CASE_ID.test(bare)) cases.push({ id: bare, level: level.toLowerCase(), struck });
  }
  return { found: true, none: cases.length === 0 && NONE_LINE.test(section), cases };
}

function patterns(id) {
  const identifier = id.toLowerCase().replace(/-/g, '_');
  return [
    { needle: id, test: new RegExp(`(?:\\b${DECLARING_CALL}|^\\s*)(['"\`])(?:${CASE_RUN_TOKEN}\\s+)*${id}(?![0-9])`) },
    { needle: identifier, test: new RegExp(`(?:\\bdef\\s+test_|${RUST_FUNCTION}(?:test_)?)${identifier}(?![0-9])`, 'i') },
  ];
}

const inTestFile = (path) => config().testCases.folders.some((pattern) => matchesPattern(pattern, path));

export function hasTest(folder, id) {
  const forms = patterns(id);
  const args = ['grep', '-I', '-i', '-F', ...forms.flatMap(({ needle }) => ['-e', needle]), 'HEAD', '--', ...config().testCases.folders.map(patternRoot)];
  const found = run('git', args, { cwd: folder });
  return found.stdout.split('\n').some((line) => {
    const [, path, ...text] = line.split(':');
    return path && inTestFile(path) && forms.some(({ test }) => test.test(text.join(':')));
  });
}

const WINDOWS_LEVELS = new Set(['device', 'device-windows']);
const ANDROID_LEVEL = 'device-android';
const BROWSER_LEVEL = 'device-browser';

/** The levels of the live cases when a browser case sits beside a device case, else null. */
export function mixedLevels(cases) {
  const levels = [...new Set(cases.filter(({ struck }) => !struck).map(({ level }) => level))];
  const device = levels.filter((level) => WINDOWS_LEVELS.has(level) || level === ANDROID_LEVEL);
  return levels.includes(BROWSER_LEVEL) && device.length > 0 ? [BROWSER_LEVEL, ...device] : null;
}

export function deviceNeed(cases, paths) {
  const live = cases.filter(({ struck }) => !struck);
  const desktop = live.some(({ level }) => WINDOWS_LEVELS.has(level));
  const mobile = live.some(({ level }) => level === ANDROID_LEVEL);
  const browser = live.some(({ level }) => level === BROWSER_LEVEL);
  if (desktop && mobile) return 'Both';
  if (desktop) return 'Desktop';
  if (mobile) return 'Mobile';
  if (browser) return 'Browser';
  return paths.some((path) => config().testCases.desktopPaths.some((pattern) => matchesPattern(pattern, path))) ? 'Desktop' : null;
}

export function missingCases(folder, cases) {
  return cases
    .filter(({ struck, level }) => !struck && CHECKED_LEVELS.has(level))
    .filter(({ id }) => !hasTest(folder, id))
    .map(({ id }) => id);
}

export function casesRefusal(folder, body, number) {
  const { found, none, cases } = readCases(body);
  if (!found || (cases.length === 0 && !none)) return `Issue #${number} has no Test cases section: add the cases or "None (<reason>)" to the issue, then call ready again.`;
  const missing = missingCases(folder, cases);
  if (missing.length > 0) return `No test carries the ID of these unit or integration cases: ${missing.join(', ')}. Name each test after its case ID, then call ready again.`;
  return null;
}
