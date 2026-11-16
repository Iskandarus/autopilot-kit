import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { ConfigError } from '../../config/load.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { BROWSER_URL, DEV_SERVER, browserConfig, loadedFrom, withoutKeys } from './support.mjs';

let service;

afterEach(async () => {
  useConfig(null);
  await service?.close();
});

test('TC-kit-browser-tester-01 a config with a browser device check, tester, agent and qa group loads and start prints the browser block without a device warning or adb', async () => {
  const loaded = loadedFrom(browserConfig());
  useConfig(loaded);
  service = await fakeService();
  const github = fakeGitHub();
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };

  const started = await steps.start(context);

  assert.deepEqual(loaded.deviceCheck, { kind: 'browser', url: BROWSER_URL });
  assert.equal(loaded.testers.browser.agent, 'qa-browser');
  assert.deepEqual(loaded.qa.browser, [{ ...DEV_SERVER, name: 'Dev server' }]);
  assert.equal(started.project.testers.browser.agent, 'qa-browser');
  assert.deepEqual(started.warnings.filter((warning) => /emulator|is not running/.test(warning)), []);
  assert.deepEqual(github.commands.filter((line) => line.startsWith('adb')), []);
});

const mutate = (change) => {
  const raw = browserConfig();
  change(raw);
  return raw;
};

const REFUSED = [
  ['a browser device check with no url', 'deviceCheck.url', (raw) => { raw.deviceCheck = { kind: 'browser' }; }],
  ['a url with no http or https', 'deviceCheck.url', (raw) => { raw.deviceCheck.url = 'localhost:5173'; }],
  ['a serial beside the browser kind', 'deviceCheck.serial', (raw) => { raw.deviceCheck.serial = 'emulator-5554'; }],
  ['a browser tester whose agent is not in agents', 'testers.browser.agent', (raw) => { raw.testers.browser.agent = 'qa-nope'; }],
  ['a browser tester while the device check is none', 'testers.browser', (raw) => { raw.deviceCheck = { kind: 'none' }; }],
  ['a browser tester while the device check is an emulator', 'testers.browser', (raw) => { raw.deviceCheck = { kind: 'emulator', serial: 'emulator-5554' }; }],
  ['a qa group that is not a tester group', 'qa.web', (raw) => { raw.qa = { web: [] }; }],
];

for (const [name, field, change] of REFUSED) {
  test(`TC-kit-browser-tester-02 ${name} is refused naming ${field}`, () => {
    assert.throws(() => loadedFrom(mutate(change)), (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.message.includes(`${field} `), error.message);
      assert.equal(error.message.includes(BROWSER_URL), false);
      assert.equal(error.message.includes('qa-nope'), false);
      return true;
    });
  });
}

test('TC-kit-browser-tester-02 a device check kind other than emulator, browser or none is refused naming the kind and the three', () => {
  const raw = mutate((config) => { config.deviceCheck = withoutKeys({ ...config.deviceCheck, kind: 'chrome' }, 'url'); });

  assert.throws(() => loadedFrom(raw), (error) => error.message.includes('deviceCheck.kind must be emulator, browser or none') && !error.message.includes('chrome'));
});
