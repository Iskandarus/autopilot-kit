import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { mcpArgs } from '../../../host/mcp.mjs';
import { SETTINGS, runSession, sessionArgs } from '../../../relay/session/run.mjs';
import { claudeArgs } from '../../../relay/window/launch.mjs';
import { FAKE_CLAUDE, closing, relayHarness } from '../../relay/support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../../relay/interactive/fake-window.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const SECOND = 'bbbbbbbb-2222-4222-8222-222222222222';
const TODAY_HEADLESS = ['-p', '--session-id', FIRST, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--settings', SETTINGS];
const TODAY_INTERACTIVE = (prompt) => ['--remote-control', 'N', '--session-id', FIRST, '--permission-mode', 'auto', '--settings', SETTINGS, prompt];
const BOTH = JSON.stringify({ mcpServers: { roadmap: { type: 'http', url: 'http://x/mcp' }, design: { command: 'design-server' } } });

let harness;

afterEach(() => harness.service.close());

const countOf = (args, name) => args.filter((arg) => arg === name).length;

async function headlessRun(mcp) {
  harness = await relayHarness({ ids: [FIRST, SECOND], sessions: [{ exit: 137 }, { closing: closing('nothing_left', 0) }] });
  if (mcp !== undefined) writeFileSync(join(harness.root, '.mcp.json'), mcp);
  const finished = harness.start({ batch: 2 });
  await harness.pollOrEnd(finished);
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return harness.calls().map((call) => call.args);
}

async function interactiveRun(mcp) {
  const window = (status, extra = {}) => ({
    writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText(status, 0)), turnEnd()] }],
    ...extra,
  });
  harness = await relayHarness({
    ids: [FIRST, SECOND],
    windows: [{ exit: { at: MINUTE, code: 1 } }, window('stopped', { onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }) })],
  });
  if (mcp !== undefined) writeFileSync(join(harness.root, '.mcp.json'), mcp);
  assert.equal(await drive(harness.sessionClock, harness.start({ batch: 2 })), 0);
  return harness.host.opened.map((opened) => opened.args);
}

test('TC-relay-mcp-servers-01 a headless session starts with --strict-mcp-config --mcp-config <root>/.mcp.json after --settings and reads one --mcp-config', async () => {
  const [args] = await headlessRun(BOTH);

  const file = join(harness.root, '.mcp.json');
  assert.deepEqual(args, [...TODAY_HEADLESS, '--strict-mcp-config', '--mcp-config', file]);
  assert.equal(countOf(args, '--mcp-config'), 1);
});

test('TC-relay-mcp-servers-01 an interactive session holds the same three flags before the prompt, which stays last, and reads one --mcp-config', async () => {
  const [args] = await interactiveRun(BOTH);

  const file = join(harness.root, '.mcp.json');
  const at = args.indexOf('--strict-mcp-config');
  assert.deepEqual(args.slice(at, at + 3), ['--strict-mcp-config', '--mcp-config', file]);
  assert.ok(args[at + 3].startsWith('--'));
  assert.equal(countOf(args, '--mcp-config'), 1);
  assert.equal(args.at(-1), claudeArgs({ name: args[1], id: FIRST, prompt: args.at(-1) }).at(-1));
  assert.deepEqual(args.filter((arg, index) => index < at || index >= at + 3), claudeArgs({ name: args[1], id: FIRST, prompt: args.at(-1) }));
});

test('TC-relay-mcp-servers-02 without a .mcp.json both lists are exactly today\'s and the problem is .mcp.json is missing', async () => {
  const [headless] = await headlessRun();
  assert.deepEqual(headless, TODAY_HEADLESS);
  harness.service.close();
  const [interactive] = await interactiveRun();

  assert.deepEqual(interactive, claudeArgs({ name: interactive[1], id: FIRST, prompt: interactive.at(-1) }));
  assert.deepEqual(mcpArgs(harness.root), { args: [], problem: '.mcp.json is missing' });
  assert.ok(harness.order.includes(`mcp_list ${FIRST}`));
});

for (const [text, problem] of [['{', '.mcp.json is not valid JSON'], ['{"mcpServers":{"figma":{}}}', '.mcp.json has no roadmap server']]) {
  test(`TC-relay-mcp-servers-03 a .mcp.json of ${text} passes no mcp flag, says ${problem} and the session still runs`, async () => {
    const [headless] = await headlessRun(text);
    assert.deepEqual(headless, TODAY_HEADLESS);
    assert.deepEqual(mcpArgs(harness.root), { args: [], problem });
    harness.plan([{ exit: 137 }, { closing: closing('nothing_left', 0) }, { closing: closing('stopped', 0) }]);
    const said = [];
    const session = await runSession({ root: harness.root, claude: [process.execPath, FAKE_CLAUDE], idleMs: 60 * MINUTE, onProblem: (line) => said.push(line) }, SECOND, '/autopilot start');

    assert.equal(said.length, 1);
    assert.ok(said[0].includes(problem) && said[0].includes(SECOND));
    assert.equal(session.code, 0);
    harness.service.close();
    const [interactive] = await interactiveRun(text);
    assert.equal(interactive.includes('--mcp-config'), false);
    assert.ok(harness.order.includes(`mcp_list ${FIRST}`));
  });
}

test('TC-relay-mcp-servers-03 the builders keep today\'s lists when no mcp arguments are given', () => {
  assert.deepEqual(sessionArgs(FIRST), TODAY_HEADLESS);
  assert.deepEqual(claudeArgs({ name: 'N', id: FIRST, prompt: 'P' }), TODAY_INTERACTIVE('P'));
});

test('TC-relay-mcp-servers-04 the measurement note exists and holds the before and the after figure', () => {
  const root = new URL('../../../../../../', import.meta.url);
  const note = new URL('docs/measurements/relay-mcp-servers.md', root);

  assert.equal(existsSync(note), true);
  const text = readFileSync(note, 'utf8');
  assert.ok(text.includes('55415'));
  assert.ok(text.includes('36702'));
});
