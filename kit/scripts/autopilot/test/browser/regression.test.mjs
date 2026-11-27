import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { loadConfig } from '../../config/load.mjs';
import { agentOf, testOnOf } from '../../parallel/testing/groups.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { writeConfig } from '../config/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { at, writeEvents } from '../testing/support.mjs';
import { arrangeWorld, fixtureText } from './support.mjs';

const ISSUE = 7803;

let world;
let service;

afterEach(async () => {
  await world?.close();
  await service?.close();
  world = null;
  service = null;
});

test('TC-kit-browser-tester-06 under the kit config start gives Test on exactly Desktop, Mobile, Both and the qa agents as before, with the emulator warning', async () => {
  service = await fakeService();
  const github = fakeGitHub({ board: { 1: 'Todo' }, testOnField: false, agentField: false, adbDevices: '' });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };

  const started = await steps.start(context);

  assert.deepEqual(github.options.testOn, ['Desktop', 'Mobile', 'Both']);
  assert.deepEqual(github.options.agent.filter((name) => name.startsWith('qa-')), ['qa-desktop', 'qa-mobile', 'qa-both']);
  assert.ok(started.warnings.includes('emulator-5554 is not running: device checks will fail.'));
  assert.equal(started.project.testers.browser, undefined);
});

test('TC-kit-browser-tester-06 both device groups are Both and qa-both, and the test-take usage text is as before', async () => {
  assert.equal(testOnOf(['desktop', 'mobile']), 'Both');
  assert.equal(agentOf(['desktop', 'mobile']), 'qa-both');
  assert.equal(testOnOf(['mobile']), 'Mobile');
  assert.equal(agentOf(['desktop']), 'qa-desktop');
  assert.equal(agentOf([]), 'none');

  world = await arrangeWorld({ issues: [ISSUE], own: true });

  assert.deepEqual(await steps['test-take'](world.context, ['tablet']), { ok: false, reason: 'Name a group: test-take <desktop|mobile>.' });
});

test('TC-kit-browser-tester-06 a Both card is taken by both groups and a fail with the other tester on the card waits for it', async () => {
  world = await arrangeWorld({ issues: [ISSUE], own: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Both' } });
  writeEvents(world.repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop', 'mobile'] });
  const { github, context } = world;

  const desktop = await steps['test-take'](context, ['desktop']);
  const mobile = await steps['test-take'](context, ['mobile']);
  const failed = await steps['test-done'](context, ['desktop', String(ISSUE), 'fail']);

  assert.equal(desktop.issue, ISSUE);
  assert.equal(mobile.issue, ISSUE);
  assert.equal(github.agents.get(ISSUE), 'qa-mobile');
  assert.equal(failed.waitFor, 'mobile');
});

test('TC-kit-browser-tester-06 the configuration of example-project loads unchanged', () => {
  const folder = mainFolder();
  writeConfig(folder.root, fixtureText('example.autopilot.config.json'));

  const loaded = loadConfig(folder.root);

  assert.deepEqual(loaded.deviceCheck, { kind: 'emulator', serial: 'emulator-5554' });
  assert.deepEqual(Object.keys(loaded.testers), []);
  assert.equal(loaded.testers.browser, undefined);
});

test('TC-kit-neutral-text-04 the neutral fixture loads with its repository, project number and worktrees folder', () => {
  const folder = mainFolder();
  writeConfig(folder.root, fixtureText('example.autopilot.config.json'));

  const loaded = loadConfig(folder.root);

  assert.equal(loaded.repository, 'example-owner/example-project');
  assert.deepEqual(loaded.project, { owner: 'example-owner', number: 1 });
  assert.equal(loaded.worktrees.folder, '../example-wt');
  assert.deepEqual(loaded.deviceCheck, { kind: 'emulator', serial: 'emulator-5554' });
});
