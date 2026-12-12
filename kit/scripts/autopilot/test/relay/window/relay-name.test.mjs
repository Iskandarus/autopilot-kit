import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openProject, useConfig } from '../../../config/active.mjs';
import { loadConfig } from '../../../config/load.mjs';
import { start } from '../../../relay.mjs';
import { windowName } from '../../../relay/session/interactive.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';
import { mainFolder } from '../../support/sandbox.mjs';
import { relayHarness } from '../support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../interactive/fake-window.mjs';
import { IDS } from '../ends/support.mjs';
import { recordPath, recordsFolder } from '../../../relay/window/records.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const ID = '3f2a9c1e-0000-4000-8000-000000000000';
const OLD_NAME = 'old name';
const NEW = 'dddddddd-4444-4444-8444-444444444444';
const LEFT = 'cccccccc-3333-4333-8333-333333333333';
const at = (minute) => `2026-10-26T10:${String(minute).padStart(2, '0')}:00.0000000Z`;

let previous;
let harness = null;

beforeEach(() => {
  previous = useConfig(null);
});

afterEach(async () => {
  delete process.env.AUTOPILOT_SANDBOX_URL;
  delete process.env.AUTOPILOT_SANDBOX_TOKEN;
  useConfig(previous);
  await harness?.service.close();
  harness = null;
});

const opened = (relayName) => {
  const { root } = mainFolder();
  writeConfig(root, { ...sandboxConfig(), repository: 'example-owner/example-project', ...(relayName === undefined ? {} : { relayName }) });
  return loadConfig(root);
};

test('TC-relay-name-01 relayName names the session and no relayName leaves the last segment of repository', () => {
  useConfig(opened(OLD_NAME));
  assert.equal(windowName({ number: 2, kind: 'continue', id: ID }), 'old name relay 2 continue 3f2a9c1e');

  useConfig(opened(undefined));
  assert.equal(windowName({ number: 2, kind: 'continue', id: ID }), 'example-project relay 2 continue 3f2a9c1e');
});

const fakeProcess = () => {
  const reports = [];
  const codes = [];
  const exits = [];
  const host = { report: (message) => reports.push(message), setExitCode: (code) => codes.push(code), exit: (code) => exits.push(code) };
  return { host, reports, codes, exits };
};

test('a normal end of the relay exits the process with its code and sets no exit code', async () => {
  harness = await relayHarness({ ids: IDS, windows: [] });
  writeConfig(harness.root, sandboxConfig());
  process.env.AUTOPILOT_SANDBOX_URL = harness.service.url;
  process.env.AUTOPILOT_SANDBOX_TOKEN = harness.service.token;
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  const { host, reports, codes, exits } = fakeProcess();

  await start([], { root: harness.root, window: harness.host, interactive: true }, host);

  assert.deepEqual(reports, []);
  assert.deepEqual(exits, [0]);
  assert.deepEqual(codes, []);
});

test('TC-relay-name-03 a relayName the command line cannot carry ends the relay with exit code 2, no window and no service call', async () => {
  harness = await relayHarness({ ids: IDS, windows: [] });
  writeConfig(harness.root, { ...sandboxConfig(), relayName: 'bad&name' });
  const { host, reports, codes, exits } = fakeProcess();

  await start([], { root: harness.root, window: harness.host, interactive: true }, host);

  assert.deepEqual(codes, [2]);
  assert.deepEqual(exits, []);
  assert.equal(reports.length, 1);
  assert.match(reports[0], /relayName/);
  assert.equal(reports[0].includes('bad&name'), false);
  assert.equal(harness.host.opened.length, 0);
  assert.equal(harness.service.state.requests.length, 0);
});

test('TC-relay-name-04 the window title and the remote control name are the relayName, and a left-over session of another name is found by its id', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({
    ids: [NEW],
    windows: [{
      writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] }],
      onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }),
    }],
  });
  writeConfig(harness.root, { ...sandboxConfig(), relayName: OLD_NAME });
  openProject(harness.root);
  const folder = recordsFolder(harness.root);
  mkdirSync(folder, { recursive: true });
  writeFileSync(recordPath(folder, LEFT), JSON.stringify({ id: LEFT, host: { pid: 30, created: at(0) }, claude: { pid: 31, created: at(1) } }));
  const kills = [];
  const processes = {
    take: () => [{ pid: 31, ppid: 30, name: 'claude.exe', commandLine: `claude --remote-control "another name relay 1 start cccccccc" --session-id ${LEFT}`, created: at(1) }],
    kill: (pids) => { kills.push([...pids]); return 0; },
  };

  const code = await drive(harness.sessionClock, harness.start({ processes }));

  assert.equal(code, 0);
  const [window] = harness.host.opened;
  const name = `${OLD_NAME} relay 1 start dddddddd`;
  assert.equal(window.title, name);
  assert.equal(window.args[window.args.indexOf('--remote-control') + 1], name);
  assert.deepEqual(kills, [[31]]);
});
