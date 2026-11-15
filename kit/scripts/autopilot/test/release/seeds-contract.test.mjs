import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { untickedItems } from '../../gates.mjs';
import { readCases } from '../../parallel/cases.mjs';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const seed = (path) => readFileSync(join(KIT_FOLDER, path), 'utf8');

test('TC-kit-seeds-and-v1-03 the task template with its slug filled reads as one unit case TC-login-01', () => {
  const { found, none, cases } = readCases(seed('.github/ISSUE_TEMPLATE/task.md').replaceAll('<slug>', 'login'));
  assert.equal(found, true);
  assert.equal(none, false);
  assert.deepEqual(cases, [{ id: 'TC-login-01', level: 'unit', struck: false }]);
});

test('TC-kit-seeds-and-v1-03 a Test cases section of None (docs only) reads as none', () => {
  const { found, none, cases } = readCases('## Test cases\n\nNone (docs only)\n\nVerify: the file exists.\n');
  assert.deepEqual({ found, none, cases }, { found: true, none: true, cases: [] });
});

test('TC-kit-seeds-and-v1-03 the Done list of the pull request template has 4 unticked items, and 0 once all are ticked', () => {
  const template = seed('.github/pull_request_template.md');
  assert.equal(untickedItems(template).length, 4);
  assert.equal(untickedItems(template.replaceAll('- [ ]', '- [x]')).length, 0);
});

test('TC-kit-seeds-and-v1-03 test-cases.md names unit and integration as the levels ready checks and the form TC-<slug>-<nn>', () => {
  const text = seed('docs/workflow/test-cases.md');
  assert.match(text, /`ready` asks for a test only of `unit` and `integration` cases/);
  assert.ok(text.includes('`TC-<slug>-<nn>`'));
});
