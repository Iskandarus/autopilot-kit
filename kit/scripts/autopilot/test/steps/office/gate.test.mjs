import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/demo-office';
const SHA = '5e1f00d0000000000000000000000000000000aa';
const TOOLS = /^(flutter|dart|node)/;
const FLUTTER = [
  'flutter pub get',
  'dart format --output=none --set-exit-if-changed lib test integration_test',
  'flutter analyze',
  'flutter test',
];

let service;
let github;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Office', status: 'progress' }] });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
});

afterEach(() => service.close());

async function readyWith(files) {
  github = fakeGitHub({
    issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Office' } },
    board: { [ISSUE]: 'In progress' },
    pulls: { [PR]: { branch: BRANCH, files } },
  });
  const result = await steps.ready(context, [String(ISSUE), String(PR), 'Adds', 'office.']);
  assert.equal(result.ok, true);
  return github.folders.filter(({ line }) => TOOLS.test(line)).map(({ line, cwd }) => `${line} @ ${basename(cwd)}`);
}

const inFolder = (folder) => FLUTTER.map((line) => `${line} @ ${folder}`);
const FORM = 'node scripts/check-repo-form.mjs @ flutter-demo-office';
const NODE = 'node --test scripts/**/*.test.mjs @ flutter-demo-office';

test('TC-office-shell-08 a pull request with office/lib/a.dart runs the Flutter checks with cwd office and not the app ones', async () => {
  assert.deepEqual(await readyWith(['office/lib/a.dart']), [FORM, ...inFolder('office'), NODE]);
});

test('TC-office-shell-08 a pull request with only docs files runs no Flutter check', async () => {
  assert.deepEqual(await readyWith(['docs/x.md']), [FORM, NODE]);
});

test('TC-office-shell-08 a pull request with only app files runs only the app checks', async () => {
  assert.deepEqual(await readyWith(['app/lib/a.dart']), [FORM, ...inFolder('app'), NODE]);
});

test('TC-office-shell-08 a pull request with app and office files runs both sets, the app first', async () => {
  assert.deepEqual(await readyWith(['app/lib/a.dart', 'office/test/a_test.dart']), [FORM, ...inFolder('app'), ...inFolder('office'), NODE]);
});

test('TC-office-shell-08 baseline runs the office checks only when office/pubspec.yaml exists', async () => {
  github = fakeGitHub({ originMain: SHA });
  const without = await steps.baseline(context);
  assert.equal(without.result, 'pass');
  assert.deepEqual(github.folders.filter(({ line }) => TOOLS.test(line)).map(({ cwd }) => basename(cwd)), ['app', 'app', 'app', 'app', 'main', 'main']);

  mkdirSync(join(context.root, 'office'), { recursive: true });
  writeFileSync(join(context.root, 'office', 'pubspec.yaml'), 'name: office\n');
  github = fakeGitHub({ originMain: 'abc0000000000000000000000000000000000001' });
  const withOffice = await steps.baseline(context);
  assert.equal(withOffice.result, 'pass');
  assert.deepEqual(github.folders.filter(({ line }) => TOOLS.test(line)).map(({ cwd }) => basename(cwd)), ['app', 'app', 'app', 'app', 'office', 'office', 'office', 'office', 'main', 'main']);
});
