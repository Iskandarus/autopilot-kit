import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { SETTINGS } from '../../../host/settings.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { closing, relayHarness } from '../../relay/support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../../relay/interactive/fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../../relay/wait/wait.mjs';
import { builtPath, mergedOnOrigin, readJson, withBans } from '../lifted-bans/support.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const OWN = 'Bash(*MYAPP_SERVICE_KEY*)';
const RELAY_DOC = join(import.meta.dirname, '..', '..', '..', '..', '..', 'docs', 'workflow', 'autopilot', 'relay.md');

let harness = null;
let restore = null;

afterEach(async () => {
  useConfig(null);
  restore?.();
  await harness?.service.close();
  [harness, restore] = [null, null];
});

const tokenVariable = (name) => useConfig(validConfig({ ...sandboxConfig(), service: { urlVariable: 'AUTOPILOT_SANDBOX_URL', tokenVariable: name } }));
const settingsOf = (args) => args[args.indexOf('--settings') + 1];
const stop = () => harness.service.addEvent('stop', { data: { mode: 'graceful' } });
const kitDeny = () => readJson(SETTINGS).permissions.deny;

function plant(content) {
  mkdirSync(harness.stateDir, { recursive: true });
  writeFileSync(builtPath(harness.stateDir), content);
}

async function headless({ variable, bans, leftOver = null }) {
  tokenVariable(variable);
  harness = await relayHarness({ ids: [FIRST], sessions: [{ closing: closing('nothing_left', 0) }] });
  restore = mergedOnOrigin(withBans(bans));
  if (leftOver !== null) plant(leftOver);
  const finished = harness.start({ batch: 2 });
  await harness.pollOrEnd(finished);
  stop();
  assert.equal(await finished, 0);
  return harness.calls().map((call) => call.args)[0];
}

async function windowed({ variable }) {
  tokenVariable(variable);
  harness = await relayHarness({ ids: [FIRST], windows: [{ writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] }], onOpen: stop }] });
  restore = mergedOnOrigin(withBans(undefined));
  assert.equal(await drive(harness.sessionClock, harness.start({ batch: 2 })), 0);
  return harness.host.opened[0].args;
}

test('TC-relay-denies-own-token-variable-01 a headless session of a project with an uncovered token variable denies commands that name it', async () => {
  const args = await headless({ variable: 'MYAPP_SERVICE_KEY' });

  assert.equal(settingsOf(args), builtPath(harness.stateDir));
  const settings = readJson(settingsOf(args));
  assert.deepEqual(settings.permissions.deny, [...kitDeny(), OWN]);
  assert.deepEqual(settings.disabledMcpjsonServers, readJson(SETTINGS).disabledMcpjsonServers);
  assert.deepEqual(settings.statusLine, readJson(SETTINGS).statusLine);
});

test('TC-relay-denies-own-token-variable-02 a window session gets the same entry', { timeout: CASE_TIMEOUT_MS }, async () => {
  const args = await windowed({ variable: 'MYAPP_SERVICE_KEY' });

  assert.equal(settingsOf(args), builtPath(harness.stateDir));
  assert.deepEqual(readJson(settingsOf(args)).permissions.deny, [...kitDeny(), OWN]);
});

describe('TC-relay-denies-own-token-variable-03', () => {
  for (const variable of ['AUTOPILOT_API_TOKEN', 'AUTOPILOT_TOKEN', 'MY_AUTOPILOT_TOKEN', 'AUTOPILOT_API_TOKEN_2']) {
    test(`TC-relay-denies-own-token-variable-03 a covered variable ${variable} adds no entry and no built file`, async () => {
      const args = await headless({ variable });

      assert.equal(settingsOf(args), SETTINGS);
      assert.equal(existsSync(builtPath(harness.stateDir)), false);
    });
  }
});

test('TC-relay-denies-own-token-variable-04 a lifted ban and an uncovered variable both show in the built file', async () => {
  const args = await headless({ variable: 'MYAPP_SERVICE_KEY', bans: ['gh api'] });

  const deny = readJson(settingsOf(args)).permissions.deny;
  assert.deepEqual(deny, [...kitDeny().filter((entry) => entry !== 'Bash(gh api *)'), OWN]);
  assert.equal(deny.filter((entry) => entry === OWN).length, 1);
});

describe('TC-relay-denies-own-token-variable-05', () => {
  const stale = JSON.stringify({ ...readJson(SETTINGS), permissions: { deny: [...kitDeny(), 'Bash(*OLD_KEY*)'] } });

  test('TC-relay-denies-own-token-variable-05 a stale built file is rewritten for the new uncovered variable only', async () => {
    const args = await headless({ variable: 'OTHER_KEY', leftOver: stale });

    assert.deepEqual(readJson(settingsOf(args)).permissions.deny, [...kitDeny(), 'Bash(*OTHER_KEY*)']);
  });

  test('TC-relay-denies-own-token-variable-05 a stale built file is removed when the variable is now covered', async () => {
    const args = await headless({ variable: 'AUTOPILOT_API_TOKEN', leftOver: stale });

    assert.equal(settingsOf(args), SETTINGS);
    assert.equal(existsSync(builtPath(harness.stateDir)), false);
  });
});

test('TC-relay-denies-own-token-variable-06 the relay document says where the entry comes from', () => {
  const paragraph = readFileSync(RELAY_DOC, 'utf8').split('\n').find((line) => line.includes('service.tokenVariable') && line.includes('relay-settings.json'));

  assert.ok(paragraph);
  assert.match(paragraph, /entry already matches[^.]*no second entry/);
});
