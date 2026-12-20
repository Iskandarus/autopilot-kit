import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { openProject, useConfig } from '../../config/active.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { sandboxConfig, writeConfig } from './support.mjs';

const ISSUE = 7;
const SANDBOX = 'example-owner/example-sandbox';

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
  const context = { ...folder, service: service.client() };

  await steps.start(context);
  await steps.status(context, [String(ISSUE), 'review']);
  await steps.depend(context, [String(ISSUE), '8']);

  const calls = github.commands.filter((line) => line.startsWith('gh '));
  assert.ok(calls.length > 0);
  assert.equal(github.ghRepositories.length, calls.length);
  for (const repository of github.ghRepositories) assert.equal(repository, SANDBOX);
  assert.equal(process.env.GH_REPO, undefined);
});
