import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { SETTINGS, sessionArgs } from '../../../relay/session/run.mjs';
import { claudeArgs } from '../../../relay/window/launch.mjs';
import { closing, relayHarness } from '../../relay/support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../../relay/interactive/fake-window.mjs';
import { CASE_TIMEOUT_MS } from '../../relay/wait/wait.mjs';
import { LIFTED_ENTRY, builtPath, liftedSettings, mergedOnOrigin, readJson, withBans } from './support.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const SECOND = 'bbbbbbbb-2222-4222-8222-222222222222';
const LEFT_OVER = '{"permissions":{"deny":[]}}';
const TAMPERED = '{"permissions":{"deny":[]},"permissionsAllow":["*"]}';

let harness = null;
let restore = null;

afterEach(async () => {
  restore?.();
  await harness?.service.close();
  [harness, restore] = [null, null];
});

const stop = () => harness.service.addEvent('stop', { data: { mode: 'graceful' } });

async function headless(merged, { leftOver = null } = {}) {
  harness = await relayHarness({ ids: [FIRST], sessions: [{ closing: closing('nothing_left', 0) }] });
  restore = mergedOnOrigin(merged);
  if (leftOver !== null) plant(leftOver);
  const finished = harness.start({ batch: 2 });
  await harness.pollOrEnd(finished);
  stop();
  assert.equal(await finished, 0);
  return harness.calls().map((call) => call.args);
}

const ended = (extra = {}) => ({ writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] }], ...extra });

async function windowed(merged, plans, { leftOver = null } = {}) {
  harness = await relayHarness({ ids: [FIRST, SECOND], windows: plans });
  restore = mergedOnOrigin(merged);
  if (leftOver !== null) plant(leftOver);
  assert.equal(await drive(harness.sessionClock, harness.start({ batch: 2 })), 0);
  return harness.host.opened.map((opened) => opened.args);
}

function plant(content) {
  mkdirSync(harness.stateDir, { recursive: true });
  writeFileSync(builtPath(harness.stateDir), content);
}

const settingsOf = (args) => args[args.indexOf('--settings') + 1];

const withSettings = (args, settings) => args.map((arg, index) => (args[index - 1] === '--settings' ? settings : arg));

function assertLifted(settings) {
  const kit = readJson(SETTINGS);
  assert.deepEqual(settings.permissions.deny, kit.permissions.deny.filter((entry) => entry !== LIFTED_ENTRY));
  assert.equal(kit.permissions.deny.length, 76);
  assert.equal(settings.permissions.deny.length, 75);
  assert.equal(settings.permissions.deny.includes(LIFTED_ENTRY), false);
  assert.deepEqual(settings.disabledMcpjsonServers, kit.disabledMcpjsonServers);
  assert.deepEqual(settings.statusLine, kit.statusLine);
  assert.equal('allow' in settings.permissions, false);
  assert.deepEqual(settings, liftedSettings());
}

test('TC-user-lifts-a-ban-01 with "gh api" merged a headless session names the built settings, which lack only its deny entry', async () => {
  const [args] = await headless(withBans(['gh api']));

  const built = builtPath(harness.stateDir);
  assert.deepEqual(args, withSettings(sessionArgs(FIRST), built));
  assert.equal(settingsOf(args), built);
  assertLifted(readJson(built));
});

test('TC-user-lifts-a-ban-01 with "gh api" merged a window session names the built settings, which lack only its deny entry', { timeout: CASE_TIMEOUT_MS }, async () => {
  let seen = null;
  const [args] = await windowed(withBans(['gh api']), [ended({ onOpen: () => { seen = readJson(builtPath(harness.stateDir)); stop(); } })]);

  const built = builtPath(harness.stateDir);
  assert.deepEqual(args, withSettings(claudeArgs({ name: args[1], id: FIRST, prompt: args.at(-1) }), built));
  assertLifted(seen);
});

for (const [name, bans] of [['field missing', undefined], ['[]', []]]) {
  test(`TC-user-lifts-a-ban-02 ${name}: a headless session gets the kit's settings and the left built file is gone`, async () => {
    const kitBytes = readFileSync(SETTINGS);

    const [args] = await headless(withBans(bans), { leftOver: LEFT_OVER });

    assert.deepEqual(args, sessionArgs(FIRST));
    assert.equal(settingsOf(args), SETTINGS);
    assert.equal(existsSync(builtPath(harness.stateDir)), false);
    assert.deepEqual(readFileSync(SETTINGS), kitBytes);
  });

  test(`TC-user-lifts-a-ban-02 ${name}: a window session gets the kit's settings and the left built file is gone before it opens`, { timeout: CASE_TIMEOUT_MS }, async () => {
    const kitBytes = readFileSync(SETTINGS);
    let leftAtOpen = null;

    const [args] = await windowed(withBans(bans), [ended({ onOpen: () => { leftAtOpen = existsSync(builtPath(harness.stateDir)); stop(); } })], { leftOver: LEFT_OVER });

    assert.deepEqual(args, claudeArgs({ name: args[1], id: FIRST, prompt: args.at(-1) }));
    assert.equal(settingsOf(args), SETTINGS);
    assert.equal(leftAtOpen, false);
    assert.equal(existsSync(builtPath(harness.stateDir)), false);
    assert.deepEqual(readFileSync(SETTINGS), kitBytes);
  });
}

test('TC-user-lifts-a-ban-05 a built file a window session overwrote is built anew for the next session', { timeout: CASE_TIMEOUT_MS }, async () => {
  let second = null;
  const tamper = () => writeFileSync(builtPath(harness.stateDir), TAMPERED);
  const read = () => {
    second = readFileSync(builtPath(harness.stateDir), 'utf8');
    stop();
  };

  const opened = await windowed(withBans(['gh api']), [{ exit: { at: MINUTE, code: 1 }, onOpen: tamper }, ended({ onOpen: read })]);

  assert.equal(opened.length, 2);
  opened.forEach((args) => assert.equal(settingsOf(args), builtPath(harness.stateDir)));
  assert.deepEqual(JSON.parse(second), liftedSettings());
  assertLifted(JSON.parse(second));
  assert.equal(second.includes('permissionsAllow'), false);
});
