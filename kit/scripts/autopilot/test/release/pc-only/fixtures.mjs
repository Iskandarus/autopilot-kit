// Test files and lists the pc-only list check is tried on; written to a temp folder by the test, never run.

export const FOLDER = 'kit/scripts/fixture';

const named = (name) => `${FOLDER}/${name}.test.mjs`;

export const FILES = {
  [named('clean')]: "test('TC-x-01 a case on Windows', { skip: process.platform !== 'win32' && 'a backslash separates a path only on Windows' }, () => {});\n",
  [named('unlisted')]: "const onWindows = process.platform === 'win32';\ntest('TC-x-02 another', { skip: onWindows }, () => {});\n",
  [named('stale')]: "test('TC-x-03 a case that no longer skips', () => {});\n",
  [named('titled')]: "test('TC-x-04 the title that is here', { skip: !hasGit(root) }, () => {});\n",
  [named('constant')]: "const mac = platform() === 'darwin';\ntest('TC-x-06 a case', { skip: mac }, () => {});\n",
  [named('windows')]: "const isWindows = true;\ntest('TC-x-07 a case', { skip: isWindows && 'reason' }, () => {});\n",
  [named('apart')]: "test('TC-x-08 a case that does not skip', () => {});\nconst note = 'linux';\ntest('TC-x-09 skip is a word here', () => {});\n",
  [named('plain')]: "test('TC-x-05 a case with no skip', () => {});\n",
};

export const listOf = (rows) => ['| File | Test | Skipped when | Reason |', '|---|---|---|---|', ...rows.map(([name, title, when = 'off Windows', reason = 'a reason']) => `| \`${named(name)}\` | \`${title}\` | ${when} | ${reason} |`)].join('\n');

export const ROWS = {
  clean: ['clean', 'TC-x-01'],
  titled: ['titled', 'TC-x-04', 'no .git'],
  stale: ['stale', 'TC-x-03'],
  wrongTitle: ['titled', 'TC-x-99', 'no .git'],
};
