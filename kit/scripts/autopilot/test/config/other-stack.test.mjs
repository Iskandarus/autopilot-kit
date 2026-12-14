import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { loadConfig } from '../../config/load.mjs';
import { checksPass } from '../../gates.mjs';
import { deviceNeed } from '../../parallel/cases.mjs';
import { connect, settingsFromEnvironment } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { sandboxConfig, writeConfig, writeFiles } from './support.mjs';

const ISSUE = 7;
const FOREIGN = /^(flutter|dart|adb|powershell)\b/;

let service;
let github;
let context;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Login', status: 'todo' }], otherProjects: [{ token: 'k-sb', polledAt: new Date().toISOString() }] });
  github = fakeGitHub({ board: { [ISSUE]: 'Todo' } });
  const folder = mainFolder();
  writeConfig(folder.root, sandboxConfig());
  writeFiles(folder.root, { 'api/a.py': 'x = 1\n', 'app/dart_defines.json': '{}', 'app/pubspec.yaml': 'name: app\n' });
  useConfig(loadConfig(folder.root));
  const env = { AUTOPILOT_SANDBOX_URL: service.url, AUTOPILOT_SANDBOX_TOKEN: 'k-sb', AUTOPILOT_API_URL: service.url, AUTOPILOT_API_TOKEN: 'k-example' };
  context = { ...folder, service: connect(settingsFromEnvironment(env)) };
});

afterEach(() => service.close());

test('TC-autopilot-project-config-02 a pull request touching api/a.py runs the form check, then ruff check . and pytest -q in api, and nothing of Flutter', () => {
  checksPass(context.root, { paths: ['api/a.py'] }, ISSUE);

  const ran = github.folders.filter(({ line }) => !line.startsWith('git '));
  assert.deepEqual(ran, [
    { line: 'node scripts/check-repo-form.mjs', cwd: context.root },
    { line: 'ruff check .', cwd: join(context.root, 'api') },
    { line: 'pytest -q', cwd: join(context.root, 'api') },
  ]);
});

test('TC-autopilot-project-config-02 begin 7 backend/login opens ../sandbox-wt/backend-login, copies nothing and runs no pub get', async () => {
  github = fakeGitHub({ board: { [ISSUE]: 'Todo' }, trackedFiles: { 'app/pubspec.yaml': 'name: app\n', 'api/a.py': 'x = 1\n' } });
  const result = await steps.begin(context, [String(ISSUE), 'backend/login']);

  const path = join(dirname(context.root), 'sandbox-wt', 'backend-login');
  assert.equal(result.ok, true);
  assert.equal(result.path, path);
  assert.deepEqual(result.agent, { ok: true, role: 'backend' });
  assert.ok(existsSync(join(path, 'app', 'pubspec.yaml')));
  assert.equal(existsSync(join(path, 'app', 'dart_defines.json')), false);
  assert.deepEqual(github.commands.filter((line) => FOREIGN.test(line)), []);
});

test('TC-autopilot-project-config-02 the device need is none for every path', () => {
  const unit = [{ id: 'TC-demo-01', level: 'unit', struck: false }];
  for (const path of ['api/a.py', 'docs/a.md', 'app/lib/x.dart', 'office/lib/a.dart', 'README.md']) assert.equal(deviceNeed(unit, [path]), null, path);
});

test('TC-autopilot-project-config-02 start gives no emulator warning and asks adb nothing', async () => {
  github = fakeGitHub({ adbDevices: '' });
  const result = await steps.start(context);
  assert.ok(!result.warnings.some((warning) => /emulator|is not running/.test(warning)), result.warnings.join(' | '));
  assert.ok(!github.commands.some((line) => line.startsWith('adb')));
});

test('TC-autopilot-project-config-02 agent 7 flutter is refused naming backend, docs', async () => {
  const result = await steps.agent(context, [String(ISSUE), 'flutter']);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'Agent is one of backend, docs, none.');
});

test('TC-autopilot-project-config-02 every service request carries Bearer k-sb and never k-example, and board calls go to Project 3', async () => {
  await steps.start(context);
  await steps.begin(context, [String(ISSUE), 'backend/login']);
  await steps.status(context, [String(ISSUE), 'review']);

  assert.ok(service.state.authorizations.length > 0);
  for (const header of service.state.authorizations) assert.equal(header, 'Bearer k-sb');
  const board = github.commands.filter((line) => line.startsWith('gh project ') && line.includes('--owner'));
  assert.ok(board.length > 0);
  for (const line of board) assert.match(line, / 3 --owner example-owner --format json/);
  const rest = github.commands.filter((command) => command.includes('/projectsV2/'));
  assert.ok(rest.length > 0);
  for (const line of rest) assert.match(line, / users\/example-owner\/projectsV2\/3\//);
  for (const line of github.commands.filter((command) => command.includes('query=@-'))) assert.match(line, /owner=example-owner -F name=example-sandbox/);
});

test('TC-autopilot-project-config-02 with no hooksPath and no decisionFiles start sets no hooks path, and decide takes only common and lead', async () => {
  await steps.start(context);
  assert.ok(!github.commands.some((line) => line.includes('hooksPath')));

  const refused = await steps.decide(context, ['Keep C: free', '--for', 'qa']);
  assert.equal(refused.reason, 'Unknown role qa; the roles are common, lead.');
  assert.equal((await steps.decide(context, ['Keep C: free', '--for', 'lead'])).ok, true);
});
