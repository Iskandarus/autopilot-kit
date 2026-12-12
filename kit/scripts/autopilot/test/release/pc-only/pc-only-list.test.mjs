import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FILES, FOLDER, ROWS, listOf } from './fixtures.mjs';
import { problems, testFilesUnder } from './list.mjs';

const REPOSITORY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '..');
const LIST = join(import.meta.dirname, 'pc-only-tests.md');

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'pc-only-'));
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const check = (rows) => {
  const root = fixtureRoot();
  return problems(root, testFilesUnder(root, FOLDER), listOf(rows));
};

test('TC-kit-suite-linux-05 a listed file with a skip and its title is clean, and a skip with no row fails and names its file', () => {
  assert.deepEqual(check([ROWS.clean, ROWS.titled]), [
    `${FOLDER}/constant.test.mjs skips by platform and is not in the list: add a row to pc-only-tests.md, or take the skip out`,
    `${FOLDER}/unlisted.test.mjs skips by platform and is not in the list: add a row to pc-only-tests.md, or take the skip out`,
    `${FOLDER}/windows.test.mjs skips by platform and is not in the list: add a row to pc-only-tests.md, or take the skip out`,
  ]);
});

test('TC-kit-suite-linux-05 a skip named by a constant of a platform spelling counts, and a skip word with a platform word on other lines does not', () => {
  const found = check([ROWS.clean, ROWS.titled]);

  assert.ok(found.some((line) => line.startsWith(`${FOLDER}/constant.test.mjs skips`)), found.join('\n'));
  assert.ok(found.some((line) => line.startsWith(`${FOLDER}/windows.test.mjs skips`)), found.join('\n'));
  assert.equal(found.some((line) => line.includes('apart.test.mjs') || line.includes('plain.test.mjs')), false, found.join('\n'));
});

test('TC-kit-suite-linux-05 a row whose title is not in its file fails and names the row', () => {
  const found = check([ROWS.clean, ROWS.wrongTitle]);

  assert.ok(found.includes(`the row of ${FOLDER}/titled.test.mjs names a title not in the file: TC-x-99`), found.join('\n'));
});

test('TC-kit-suite-linux-05 a listed file with no skip left fails and names it', () => {
  const found = check([ROWS.clean, ROWS.titled, ROWS.stale]);

  assert.ok(found.includes(`the row of ${FOLDER}/stale.test.mjs lists a file with no platform skip left: take the row out of pc-only-tests.md`), found.join('\n'));
});

test('TC-kit-suite-linux-05 a row of a file that does not exist, a missing reason and an unknown when are named', () => {
  const root = fixtureRoot();
  const files = testFilesUnder(root, FOLDER);

  const found = problems(root, files, `${listOf([ROWS.clean])}\n| \`${FOLDER}/gone.test.mjs\` | \`x\` | sometimes | |`);

  assert.ok(found.includes(`the row of ${FOLDER}/gone.test.mjs names a file that is not a test file`), found.join('\n'));
  assert.ok(found.includes(`the row of ${FOLDER}/gone.test.mjs says "sometimes" for when it is skipped`), found.join('\n'));
  assert.ok(found.includes(`the row of ${FOLDER}/gone.test.mjs gives no reason`), found.join('\n'));
});

test('TC-kit-suite-linux-06 the list of this repository and its test files agree in both directions, and the rows include the known ones', () => {
  const markdown = readFileSync(LIST, 'utf8');
  const files = testFilesUnder(REPOSITORY, 'kit/scripts');

  assert.deepEqual(problems(REPOSITORY, files, markdown), []);
  for (const name of ['temp/orphan/executable.test.mjs', 'temp/gate.test.mjs', 'release/hooks.test.mjs', 'form/rules/form-rules.test.mjs']) {
    assert.ok(markdown.includes(`/${name}\``), name);
  }
  assert.match(markdown, /executable\.test\.mjs`[^\n]*off Windows[^\n]*backslash/);
  assert.match(markdown, /form-rules\.test\.mjs`[^\n]*no \.git/);
});
