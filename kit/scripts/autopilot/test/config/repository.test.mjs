import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { openProject, useConfig } from '../../config/active.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { IDS } from '../relay/ends/support.mjs';
import { closing, relayHarness, until } from '../relay/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { sandboxConfig, writeConfig } from './support.mjs';

const ISSUE = 7;
const SANDBOX = 'example-owner/example-sandbox';
const quiet = { out: { isTTY: false, write: () => {} } };

let outerRepository;
let previousConfig;
let closeService;

beforeEach(() => {
  outerRepository = process.env.GH_REPO;
  delete process.env.GH_REPO;
  previousConfig = useConfig(null);
  closeService = null;
});

afterEach(async () => {
  await closeService?.();
  useConfig(previousConfig);
  if (outerRepository === undefined) delete process.env.GH_REPO;
  else process.env.GH_REPO = outerRepository;
});

test('TC-autopilot-project-config-02 every gh call of the steps goes to example-owner/example-sandbox, and the process environment keeps no GH_REPO', async () => {
  const service = await fakeService({ rows: [{ issue: ISSUE, title: 'Login', status: 'todo' }] });
  closeService = () => service.close();
  const github = fakeGitHub({ board: { [ISSUE]: 'Todo' } });
  const folder = mainFolder();
  writeConfig(folder.root, sandboxConfig());
  openProject(folder.root);
  const context = { ...folder, service: connect({ url: service.url, token: service.token }) };

  await steps.start(context);
  await steps.status(context, [String(ISSUE), 'review']);
  await steps.depend(context, [String(ISSUE), '8']);

  const calls = github.commands.filter((line) => line.startsWith('gh '));
  assert.ok(calls.length > 0);
  assert.equal(github.ghRepositories.length, calls.length);
  for (const repository of github.ghRepositories) assert.equal(repository, SANDBOX);
  assert.equal(process.env.GH_REPO, undefined);
});

test('TC-autopilot-project-config-02 a relay session started after the project is opened gets no GH_REPO in its environment', async () => {
  const harness = await relayHarness({ ids: IDS, windows: [] });
  closeService = () => harness.service.close();
  writeConfig(harness.root, sandboxConfig());
  assert.equal(openProject(harness.root).repository, SANDBOX);
  harness.plan([{ closing: closing('batch_done', 1), files: { [join(harness.stateDir, 'STOP')]: 'graceful' } }]);

  const finished = harness.start({ interactive: false, batch: 3, ...quiet });
  const ended = {};
  finished.then((code) => { ended.code = code; }, (error) => { ended.error = error; });
  await until(() => 'code' in ended || 'error' in ended, 'the relay to end');
  if (ended.error) throw ended.error;
  assert.equal(ended.code, 0);

  const [call] = harness.calls();
  assert.equal(call.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, '0');
  assert.equal(call.env.GH_REPO, undefined);
});
