import '../../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { NO_GIT_REASON, hasGit } from '../../autopilot/test/release/source/kit-repository.mjs';
import { OWN_FORM, OWN_ROOT, TODAYS_OUTPUT } from './own-config.mjs';
import { CHECK, sandboxTree } from './tree.mjs';

const run = (cwd) => {
  const { status, stdout, stderr } = spawnSync('node', [CHECK], { cwd, encoding: 'utf8' });
  return { status, stdout: stdout.replace(/commit [0-9a-f]+,/, 'commit X,'), stderr };
};

const inTree = (form, check) => {
  const tree = sandboxTree(form);
  try {
    check(tree.root);
  } finally {
    tree.remove();
  }
};

const CLEAN_SECTIONS = [
  '== non-ASCII characters (first three per file)',
  '== task references (#<n>, PHA-<n>)',
  '== files past 350 lines',
  '== folders past 7 files',
  '== team plugins enabled in the committed settings',
  '== HTML, CSS, JS files forbidden in docs/',
];

test('TC-form-rules-config-01 this repository passes with the form rules of its configuration and prints the sections of today', { skip: !hasGit(OWN_ROOT) && NO_GIT_REASON }, () => {
  const { status, stdout } = run(OWN_ROOT);
  assert.equal(status, 0);
  const lines = stdout.split('\n');
  assert.match(lines[0], /^repo form check, commit X, \d+ files known to git$/);
  for (const title of CLEAN_SECTIONS) assert.equal(lines[lines.indexOf(title) + 1], 'clean');
  assert.equal(lines.at(-2), 'Repo form is clean.');
});

test('TC-form-rules-config-02 the form rules of this project give the output of the script before they moved into the configuration', () => {
  inTree(OWN_FORM, (root) => {
    const { status, stdout } = run(root);
    assert.equal(status, 1);
    assert.equal(stdout, TODAYS_OUTPUT);
  });
});

test('TC-form-rules-config-02 another form section changes what is reported', () => {
  const other = { ...OWN_FORM, maxFileLines: 500, maxFilesPerFolder: 10, exemptions: [] };
  inTree(other, (root) => {
    const { status, stdout } = run(root);
    assert.equal(status, 1);
    assert.doesNotMatch(stdout, /docs\/a\.md/);
    assert.doesNotMatch(stdout, /app\/pubspec\.lock/);
    assert.doesNotMatch(stdout, /folders past 10 files\n(?!clean)/);
    assert.match(stdout, /== files past 500 lines\nclean/);
    assert.match(stdout, /== folders past 10 files\nclean/);
    assert.match(stdout, /app\/lib\/l10n\/app_ru\.arb:1:\d+ U\+/);
    assert.match(stdout, /Owners of the files above: Docs, the Flutter engineer\./);
  });
});

const REFUSED = [
  ['a file length of 0', (form) => ({ ...form, maxFileLines: 0 }), 'form.maxFileLines'],
  ['a files-per-folder of -1', (form) => ({ ...form, maxFilesPerFolder: -1 }), 'form.maxFilesPerFolder'],
  ['an exemption with no reason', (form) => ({ ...form, exemptions: [{ rules: ['file-length'], path: 'app/pubspec.lock' }] }), 'form.exemptions[0].reason'],
];

for (const [name, change, field] of REFUSED) {
  test(`TC-form-rules-config-03 ${name} stops the check with one line naming the field`, () => {
    inTree(change(OWN_FORM), (root) => {
      const { status, stdout, stderr } = run(root);
      assert.equal(status, 2);
      assert.equal(stdout, '');
      assert.equal(stderr, `autopilot.config.json: ${field} ${field.endsWith('reason') ? 'is missing or not of its form' : 'must be a whole number above 0'}.\n`);
    });
  });
}

test('TC-form-rules-config-03 a configuration without a form section stops the check with one line', () => {
  inTree(undefined, (root) => {
    const { status, stdout, stderr } = run(root);
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.equal(stderr, 'autopilot.config.json: form is missing.\n');
  });
});

test('a team whose board the setup has not made yet, with no project number, is checked by its form rules', () => {
  const tree = sandboxTree(OWN_FORM, { board: false });
  try {
    const { status, stdout, stderr } = run(tree.root);
    assert.equal(stderr, '');
    assert.equal(status, 1);
    assert.match(stdout, /^== files past 350 lines\ndocs\/a\.md/m);
  } finally {
    tree.remove();
  }
});
