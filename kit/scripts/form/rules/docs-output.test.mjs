import '../../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { committedRepo, sandboxConfig } from '../../autopilot/test/config/support.mjs';
import { CONFIG_FILE, OWN_FORM, TODAYS_OUTPUT } from './own-config.mjs';
import { CHECK, sandboxTree } from './tree.mjs';

const HINT = 'Exceptions live in the form section of autopilot.config.json, each with its reason.';

const HANDBOOK_FORM = { ...OWN_FORM, docs: { folder: 'handbook/', forbiddenExtensions: ['.html', '.svg'], neverExempt: ['.js'] } };

const withTree = (form, files, check) => {
  const root = mkdtempSync(join(tmpdir(), 'docs-output-'));
  try {
    committedRepo(root, { ...files, [CONFIG_FILE]: JSON.stringify({ ...sandboxConfig(), form }, null, 2) });
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const runCheck = (root) => spawnSync('node', [CHECK], { cwd: root, encoding: 'utf8' }).stdout;

const sectionAfter = (lines, title) => {
  const start = lines.indexOf(title);
  const end = lines.indexOf('', start);
  return lines.slice(start + 1, end);
};

test('TC-form-output-config-01 the docs title and its list come from the configured folder and extensions', () => {
  withTree(HANDBOOK_FORM, { 'handbook/index.html': '<p>a</p>\n', 'handbook/logo.svg': '<svg/>\n', 'docs/readme.html': '<p>b</p>\n' }, (root) => {
    const lines = runCheck(root).split('\n');
    assert.ok(lines.includes('== HTML, SVG files forbidden in handbook/'));
    assert.deepEqual(sectionAfter(lines, '== HTML, SVG files forbidden in handbook/'), ['handbook/index.html', 'handbook/logo.svg']);
    assert.ok(!lines.some((line) => line.startsWith('== ') && line.includes('docs/') && line.includes('forbidden')));
  });
});

test('TC-form-output-config-02 a single configured extension is named without a comma', () => {
  const form = { ...OWN_FORM, docs: { folder: 'docs/', forbiddenExtensions: ['.xml'], neverExempt: ['.js'] } };
  withTree(form, { 'docs/feed.xml': '<feed/>\n' }, (root) => {
    const lines = runCheck(root).split('\n');
    assert.ok(lines.includes('== XML files forbidden in docs/'));
    assert.deepEqual(sectionAfter(lines, '== XML files forbidden in docs/'), ['docs/feed.xml']);
  });
});

test('TC-form-output-config-03 this repository keeps its docs title and its sections, and the hint names the form section', () => {
  const tree = sandboxTree(OWN_FORM);
  try {
    const stdout = runCheck(tree.root).replace(/commit [0-9a-f]+,/, 'commit X,');
    assert.equal(stdout, TODAYS_OUTPUT);
  } finally {
    tree.remove();
  }
});

test('TC-form-output-config-04 the hint names the form section whatever the docs folder is', () => {
  withTree(HANDBOOK_FORM, { 'handbook/index.html': '<p>a</p>\n' }, (root) => {
    const stdout = runCheck(root);
    assert.equal(stdout.split('\n').at(-2), HINT);
    assert.ok(!stdout.includes('EXCEPTIONS list'));
    assert.ok(!stdout.split('\n').some((line) => line.startsWith('== ') && line.includes('docs/')));
  });
});

test('TC-form-output-config-05 an empty list of forbidden extensions reports no docs section and does not list the file', () => {
  const form = { ...OWN_FORM, docs: { folder: 'docs/', forbiddenExtensions: [], neverExempt: ['.js'] } };
  withTree(form, { 'docs/index.html': '<p>a</p>\n' }, (root) => {
    const stdout = runCheck(root);
    assert.ok(!stdout.includes('files forbidden in'));
    assert.ok(!stdout.includes('docs/index.html'));
  });
});

const runCheckResult = (root) => spawnSync('node', [CHECK], { cwd: root, encoding: 'utf8' });

const PDF_FORM = { ...OWN_FORM, docs: { folder: 'docs/', forbiddenExtensions: ['.pdf'], neverExempt: ['.js'] } };

test('TC-form-binary-forbidden-ext-01 a forbidden binary extension in the docs folder is reported and fails the check', () => {
  withTree(PDF_FORM, { 'docs/manual.pdf': '%PDF\0binary\n' }, (root) => {
    const result = runCheckResult(root);
    const lines = result.stdout.split('\n');
    assert.deepEqual(sectionAfter(lines, '== PDF files forbidden in docs/'), ['docs/manual.pdf']);
    assert.equal(result.status, 1);
  });
});

test('TC-form-binary-forbidden-ext-02 a text extension holding binary content is reported in the docs folder', () => {
  const form = { ...OWN_FORM, docs: { folder: 'docs/', forbiddenExtensions: ['.html'], neverExempt: ['.js'] } };
  withTree(form, { 'docs/page.html': '<p>\0</p>\n' }, (root) => {
    const lines = runCheck(root).split('\n');
    assert.deepEqual(sectionAfter(lines, '== HTML files forbidden in docs/'), ['docs/page.html']);
  });
});

test('TC-form-binary-forbidden-ext-03 a binary file in the docs folder stays out of the character and length rules', () => {
  const content = `\u00e9\n${'line\n'.repeat(400)}`;
  withTree(PDF_FORM, { 'docs/manual.pdf': content }, (root) => {
    const lines = runCheck(root).split('\n');
    assert.deepEqual(sectionAfter(lines, '== non-ASCII characters (first three per file)'), ['clean']);
    assert.deepEqual(sectionAfter(lines, '== files past 350 lines'), ['clean']);
    assert.deepEqual(sectionAfter(lines, '== PDF files forbidden in docs/'), ['docs/manual.pdf']);
  });
});

test('TC-form-binary-forbidden-ext-04 a binary file outside the docs folder is not reported by the docs rule', () => {
  withTree(PDF_FORM, { 'assets/manual.pdf': '%PDF\0binary\n' }, (root) => {
    const stdout = runCheck(root);
    assert.ok(!stdout.includes('assets/manual.pdf'));
    assert.equal(stdout.split('\n').at(-2), 'Repo form is clean.');
  });
});

test('TC-form-binary-forbidden-ext-05 this repository reports no docs finding for binary files whose extension is not forbidden', () => {
  withTree(OWN_FORM, { 'docs/diagram.png': '\0png\n', 'docs/spec.pdf': '\0pdf\n' }, (root) => {
    const lines = runCheck(root).split('\n');
    assert.deepEqual(sectionAfter(lines, '== HTML, CSS, JS files forbidden in docs/'), ['clean']);
    assert.ok(!lines.some((line) => line.includes('docs/diagram.png') || line.includes('docs/spec.pdf')));
  });
});
