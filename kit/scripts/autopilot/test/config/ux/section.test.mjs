import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../support.mjs';

const NOT_OBJECT = 'ux must be an object.';
const NO_PATHS = 'ux.paths must be a list that is not empty.';
const NOT_PATTERN = 'ux.paths[0] is not a path, a folder/ or folder/**/*suffix.';
const FILES = ['profile', 'rules', 'platform'];

const load = (ux) => validConfig({ ...sandboxConfig(), ux });

const WRONG = [
  [null, NOT_OBJECT],
  [['app/'], NOT_OBJECT],
  ['app/', NOT_OBJECT],
  [{}, NO_PATHS],
  [{ paths: [] }, NO_PATHS],
  [{ paths: 'app/' }, NO_PATHS],
  [{ paths: ['/app'] }, NOT_PATTERN],
  [{ paths: ['app/*'] }, NOT_PATTERN],
  [{ path: ['app/'], paths: ['app/'] }, 'ux.path is not a field.'],
  ...FILES.flatMap((field) => [
    ...['', 5].map((value) => [{ paths: ['app/'], [field]: value }, `ux.${field} is missing or not of its form.`]),
    ...['../p.md', 'C:/p.md', 'docs/', '/p.md', 'docs\\p.md'].map((value) => [{ paths: ['app/'], [field]: value }, `ux.${field} must be a file inside the project.`]),
  ]),
];

for (const [ux, line] of WRONG) {
  test(`TC-ux-report-gate-06 the section ${JSON.stringify(ux)} is refused with its field named`, () => {
    assert.throws(() => load(ux), (error) => error instanceof ConfigError && error.message === `autopilot.config.json: ${line}`);
  });
}

test('TC-ux-report-gate-06 a section with its paths alone loads with the three default files', () => {
  assert.deepEqual(load({ paths: ['app/'] }).ux, { paths: ['app/'], profile: 'docs/ux/profile.md', rules: 'docs/ux/rules.md', platform: 'docs/ux/platform.md' });
});

test('TC-ux-report-gate-06 the files a project names are kept', () => {
  const ux = { paths: ['app/', 'web/**/*.css'], profile: 'ux/who.md', rules: 'ux/learned.md', platform: 'ux/kiosk.md' };

  assert.deepEqual(load(ux).ux, ux);
});

test('TC-ux-report-gate-06 no section loads as null', () => {
  assert.equal(validConfig(sandboxConfig()).ux, null);
});
