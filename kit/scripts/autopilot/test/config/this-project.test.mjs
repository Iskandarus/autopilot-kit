import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, before, beforeEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { loadConfig } from '../../config/load.mjs';
import { baselineChecks, readyChecks } from '../../gates.mjs';
import { agentOptions } from '../../parallel/agent.mjs';
import { deviceNeed, hasTest } from '../../parallel/cases.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { OWN_ROOT, committedRepo, writeFiles } from './support.mjs';

const ISSUE = 900;
const FORM = 'node scripts/check-repo-form.mjs';
const NODE_TEST = 'node --test scripts/**/*.test.mjs';
const FLUTTER = ['flutter pub get', 'dart format --output=none --set-exit-if-changed lib test integration_test', 'flutter analyze', 'flutter test'];
const NAMES = ['flutter pub get', 'dart format', 'flutter analyze', 'flutter test'];
const AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer', 'qa-desktop', 'qa-mobile', 'qa-both'];
const JNI = 'app/android/app/src/main/jniLibs/x86_64';

let service;
let github;
let context;

const planOf = (checks) => checks.map(({ name, command, args, cwd }) => ({ name, line: [command, ...args].join(' '), cwd }));
const flutterIn = (cwd, suffix = '') => FLUTTER.map((line, index) => ({ name: `${NAMES[index]}${suffix}`, line, cwd }));
const caseOf = (level) => ({ id: 'TC-demo-01', level, struck: false });

before(() => {
  useConfig(loadConfig(OWN_ROOT));
});

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Demo', status: 'todo' }] });
  github = fakeGitHub({ board: { [ISSUE]: 'Todo' } });
  context = { ...mainFolder(), service: service.client() };
});

afterEach(() => service.close());

test('TC-autopilot-project-config-01 ready plans the form check, the four Flutter checks in app, then node --test for an app/ change', () => {
  const root = context.root;
  assert.deepEqual(planOf(readyChecks(root, ['app/lib/x.dart'])), [
    { name: 'check-repo-form', line: FORM, cwd: root },
    ...flutterIn(join(root, 'app')),
    { name: 'node --test', line: NODE_TEST, cwd: root },
  ]);
  assert.equal(readyChecks(root, ['app/lib/x.dart']).at(-1).ownTemp, true);
});

test('TC-autopilot-project-config-01 an office/ change adds the four commands named (office) in office, and docs only runs the form check and node --test', () => {
  const root = context.root;
  assert.deepEqual(planOf(readyChecks(root, ['office/lib/a.dart'])), [
    { name: 'check-repo-form', line: FORM, cwd: root },
    ...flutterIn(join(root, 'office'), ' (office)'),
    { name: 'node --test', line: NODE_TEST, cwd: root },
  ]);
  assert.deepEqual(planOf(readyChecks(root, ['docs/a.md', 'docs/workflow/b.md'])).map(({ line }) => line), [FORM, NODE_TEST]);
  assert.deepEqual(planOf(baselineChecks(root)).map(({ line }) => line), [...FLUTTER, NODE_TEST, FORM]);
});

test('TC-autopilot-project-config-01 begin 900 ops/x opens <parent of root>/example-wt/ops-x and copies the defines, local.properties and the .so files', async () => {
  writeFiles(context.root, { 'app/dart_defines.json': '{}', 'app/android/local.properties': 'sdk.dir=x', [`${JNI}/libtdjson.so`]: 'so', [`${JNI}/notes.txt`]: 'not copied' });

  const result = await steps.begin(context, [String(ISSUE), 'ops/x']);

  const path = join(dirname(context.root), 'example-wt', 'ops-x');
  assert.equal(result.ok, true);
  assert.equal(result.path, path);
  assert.equal(readFileSync(join(path, 'app/dart_defines.json'), 'utf8'), '{}');
  assert.equal(readFileSync(join(path, 'app/android/local.properties'), 'utf8'), 'sdk.dir=x');
  assert.equal(readFileSync(join(path, JNI, 'libtdjson.so'), 'utf8'), 'so');
  assert.equal(existsSync(join(path, JNI, 'notes.txt')), false);
});

test('TC-autopilot-project-config-01 the device need follows the case levels, then the app/ paths, and is none for docs only', () => {
  assert.equal(deviceNeed([caseOf('device-windows')], []), 'Desktop');
  assert.equal(deviceNeed([caseOf('device-android')], []), 'Mobile');
  assert.equal(deviceNeed([caseOf('device-windows'), caseOf('device-android')], []), 'Both');
  assert.equal(deviceNeed([caseOf('unit')], ['app/lib/x.dart']), 'Desktop');
  assert.equal(deviceNeed([caseOf('unit')], ['docs/a.md']), null);
});

test('TC-autopilot-project-config-01 a case ID is found in app/test, app/integration_test, app/tool/*_test.dart, office/test and scripts/**/*.test.mjs only', () => {
  replaceRunner(null);
  const line = (id) => `test('${id} works', () {});\n`;
  const repo = committedRepo(join(mkdtempSync(join(tmpdir(), 'config-cases-')), 'repo'), {
    'app/test/a_test.dart': line('TC-demo-01'),
    'app/integration_test/b_test.dart': line('TC-demo-02'),
    'app/tool/probe/c_test.dart': line('TC-demo-03'),
    'office/test/d_test.dart': line('TC-demo-04'),
    'scripts/x/e.test.mjs': line('TC-demo-05'),
    'app/tool/probe/c.dart': line('TC-demo-06'),
    'scripts/x/e.mjs': line('TC-demo-07'),
    'app/lib/f_test.dart': line('TC-demo-08'),
  });
  const found = ['01', '02', '03', '04', '05', '06', '07', '08'].map((n) => hasTest(repo, `TC-demo-${n}`));
  assert.deepEqual(found, [true, true, true, true, true, false, false, false]);
});

test('TC-autopilot-project-config-01 board calls go to Project 1 of example-owner, and a card is read from example-owner/example-project', async () => {
  const NO_CARD = 901;
  await steps.status(context, [String(ISSUE), 'progress']);
  await steps.status(context, [String(NO_CARD), 'progress']);

  const restCalls = github.commands.filter((line) => line.includes('/projectsV2/'));
  assert.ok(restCalls.length > 0);
  for (const line of restCalls) assert.match(line, / users\/example-owner\/projectsV2\/1\//);
  const board = github.commands.filter((line) => line.startsWith('gh project ') && line.includes('--owner'));
  assert.ok(board.length > 0);
  for (const line of board) assert.match(line, / 1 --owner example-owner --format json/);
  const reads = github.commands.filter((line) => line.includes('query=@-'));
  assert.ok(reads.length > 0);
  for (const line of reads) assert.ok(line.endsWith(`-F owner=example-owner -F name=example-project -F number=${NO_CARD}`), line);
});

test('TC-autopilot-project-config-01 agent accepts the ten options of this project, and no other', async () => {
  assert.deepEqual(agentOptions(), AGENTS);
  for (const name of AGENTS) assert.equal((await steps.agent(context, [String(ISSUE), name])).ok, true, name);
  const refused = await steps.agent(context, [String(ISSUE), 'backend']);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, `Agent is one of ${[...AGENTS, 'none'].join(', ')}.`);
});

test('TC-autopilot-project-config-01 start warns that emulator-5554 is not running when adb devices lacks it', async () => {
  fakeGitHub({ adbDevices: 'emulator-5556\tdevice\n' });
  const result = await steps.start(context);
  assert.ok(result.warnings.includes('emulator-5554 is not running: device checks will fail.'));

  fakeGitHub();
  const listed = await steps.start({ ...context, ...mainFolder() });
  assert.ok(!listed.warnings.some((warning) => warning.includes('emulator')));
});

test('TC-autopilot-project-config-01 start points core.hooksPath at .githooks, and decide takes the decision files common, lead, qa, design and app', async () => {
  await steps.start(context);
  assert.ok(github.folders.some(({ line, cwd }) => line === 'git config core.hooksPath .githooks' && cwd === context.root));

  assert.equal((await steps.decide(context, ['Keep C: free', '--for', 'qa,design,app'])).ok, true);
  const refused = await steps.decide(context, ['Keep C: free', '--for', 'office']);
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'Unknown role office; the roles are common, lead, qa, design, app.');
});
