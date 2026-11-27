import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SETTINGS, sessionArgs } from '../../../relay/session/run.mjs';
import { claudeArgs, startLine } from '../../../relay/window/launch.mjs';
import { closing, relayHarness, until } from '../support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from '../interactive/fake-window.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const SECOND = 'bbbbbbbb-2222-4222-8222-222222222222';
const TODAY_HEADLESS = ['-p', '--session-id', FIRST, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--settings', SETTINGS];
const TODAY_INTERACTIVE = (prompt) => ['--remote-control', 'N', '--session-id', FIRST, '--permission-mode', 'auto', '--settings', SETTINGS, prompt];

let harness;

afterEach(() => harness.service.close());

const countOf = (args, name) => args.filter((arg) => arg === name).length;

async function headlessRun(options) {
  harness = await relayHarness({ ids: [FIRST, SECOND], sessions: [{ exit: 137 }, { closing: closing('nothing_left', 0) }] });
  const finished = harness.start({ batch: 2, ...options });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);
  return harness.calls().map((call) => call.args);
}

async function interactiveRun(options) {
  const window = (status, extra = {}) => ({
    writes: [{ at: 0, entries: [typed('the prompt')] }, { at: MINUTE, entries: [lead(closingText(status, 0)), turnEnd()] }],
    ...extra,
  });
  harness = await relayHarness({
    ids: [FIRST, SECOND],
    windows: [{ exit: { at: MINUTE, code: 1 } }, window('stopped', { onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }) })],
  });
  assert.equal(await drive(harness.sessionClock, harness.start({ batch: 2, ...options })), 0);
  return harness.host.opened.map((opened) => opened.args);
}

test('TC-relay-lead-model-01 with a model every headless session, the recover one too, holds --model once and the other arguments keep their order', async () => {
  const sessions = await headlessRun({ leadModel: 'sonnet' });

  assert.equal(sessions.length, 2);
  sessions.forEach((args, index) => {
    assert.equal(countOf(args, '--model'), 1);
    assert.deepEqual(args, [...sessionArgs([FIRST, SECOND][index]), '--model', 'sonnet']);
  });
});

test('TC-relay-lead-model-01 with a model every interactive session holds --model once before the prompt, and the rest is as today', async () => {
  const sessions = await interactiveRun({ leadModel: 'sonnet' });

  assert.equal(sessions.length, 2);
  sessions.forEach((args, index) => {
    const id = [FIRST, SECOND][index];
    const today = claudeArgs({ name: args[1], id, prompt: args.at(-1) });
    assert.equal(countOf(args, '--model'), 1);
    assert.deepEqual(args, [...today.slice(0, -1), '--model', 'sonnet', today.at(-1)]);
  });
});

test('TC-relay-lead-model-01 a full model id passes through the interactive start line and does not throw', () => {
  const args = claudeArgs({ name: 'example-project relay 1 start aaaaaaaa', id: FIRST, prompt: '/autopilot start', model: 'claude-sonnet-5-5' });

  const line = startLine({ title: 'example-project relay 1 start aaaaaaaa', args });

  assert.ok(line.includes(' --model claude-sonnet-5-5 '));
});

test('TC-relay-lead-model-01 without the flag the headless arguments are exactly today\'s and hold no --model', async () => {
  const sessions = await headlessRun({});

  assert.deepEqual(sessions[0], TODAY_HEADLESS);
  assert.deepEqual(sessions[1], [...TODAY_HEADLESS.slice(0, 2), SECOND, ...TODAY_HEADLESS.slice(3)]);
  assert.equal(sessions.flat().includes('--model'), false);
});

test('TC-relay-lead-model-01 without the flag the interactive arguments are exactly today\'s and hold no --model', async () => {
  const sessions = await interactiveRun({});

  sessions.forEach((args) => {
    assert.deepEqual(args, claudeArgs({ name: args[1], id: args[3], prompt: args.at(-1) }));
  });
  assert.equal(sessions.flat().includes('--model'), false);
});

test('TC-relay-lead-model-01 the probes that build the lines without a model get the lines of today', () => {
  assert.deepEqual(sessionArgs(FIRST), TODAY_HEADLESS);
  assert.deepEqual(claudeArgs({ name: 'N', id: FIRST, prompt: 'P' }), TODAY_INTERACTIVE('P'));
  assert.equal(startLine({ title: 'T', args: claudeArgs({ name: 'N', id: FIRST, prompt: 'P', model: null }) }).includes('--model'), false);
});
