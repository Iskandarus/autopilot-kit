import { HOME, TEMP } from '../../../support/sandbox.mjs';
import { fileOf } from '../card/support.mjs';
import { russianFor } from '../chat/support.mjs';
import { SOURCE } from '../notices/support.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from '../../../../config/active.mjs';
import { projectName } from '../../../../runtime/claude-code/folders.mjs';
import { childEnvironment } from '../../../support/cli-shim.mjs';
import { fakeService } from '../../../support/fake-service.mjs';

const SKILL = fileURLToPath(new URL('../../../../skill.mjs', import.meta.url));
const SESSION = '3f2a9c1e-0b7d-4c52-9a61-5d0e8f7a2b14';
const REASON = "The kit cannot tell the owner's words in a hosted session from the prompt of its host, so no agreement is recorded from this chat: send the plan with plan 500 --propose, and the owner agrees it in the bot.";
const run = promisify(execFile);

let service;

beforeEach(async () => {
  service = await fakeService();
});

afterEach(() => service.close());

const completeFile = () => ['--ru-file', fileOf(russianFor(SOURCE))];

async function refusedInHostedSession(args, prepare = () => {}) {
  const log = join(mkdtempSync(join(TEMP, 'hosted-plan-')), 'gh-calls.log');
  const { urlVariable, tokenVariable } = config().service;
  const { cwd, env } = childEnvironment({ AUTOPILOT_HOST: '4242', CLAUDE_CODE_SESSION_ID: SESSION, FAKE_GH_LOG: log, [urlVariable]: service.url, [tokenVariable]: service.token, NODE_NO_WARNINGS: '1' });
  prepare(cwd);

  const { stdout } = await run(process.execPath, [SKILL, 'plan', '500', '--agreed-in-chat', ...args], { cwd, env, encoding: 'utf8' });

  assert.deepEqual(JSON.parse(stdout), { ok: false, reason: REASON });
  assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '');
  assert.deepEqual(service.state.requests, []);
}

for (const [name, args] of [['without --ru-file', () => []], ['with a complete --ru-file', completeFile]]) {
  test(`TC-hosted-chat-agreement-01 plan 500 --agreed-in-chat ${name} is refused in a hosted session with the reason that names the bot, with no gh call and no request`, async () => {
    await refusedInHostedSession(args());
  });
}

const AGREED = 'I agree the plan of issue 500, version 1. Record it.';
const human = (more) => ({ type: 'user', message: { role: 'user', content: AGREED }, origin: { kind: 'human' }, turnOrigin: 'human', ...more });

const LAST_ENTRIES = {
  'a human entry with promptSource typed': human({ promptSource: 'typed' }),
  'a human entry with promptSource queued': human({ promptSource: 'queued' }),
  'a human entry with no promptSource': human(),
  'an entry of a peer': { type: 'user', message: { role: 'user', content: AGREED }, isMeta: true, origin: { kind: 'peer' }, promptSource: 'system' },
  'a tool_result': { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: AGREED }] } },
};

function writeTranscript(mainFolder, last) {
  const folder = join(HOME, '.claude', 'projects', projectName(mainFolder));
  mkdirSync(folder, { recursive: true });
  const asked = { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Do you agree the plan of issue 500?' }], stop_reason: 'end_turn' } };
  const entries = [asked, last].map((entry, index) => ({ ...entry, sessionId: SESSION, cwd: mainFolder, timestamp: `2026-12-21T09:2${index}:00.000Z` }));
  writeFileSync(join(folder, `${SESSION}.jsonl`), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
}

for (const [name, last] of Object.entries(LAST_ENTRIES)) {
  test(`TC-hosted-chat-agreement-02 a transcript that ends in ${name} agreeing the plan changes nothing in the refusal`, async () => {
    await refusedInHostedSession(completeFile(), (mainFolder) => writeTranscript(mainFolder, last));
  });
}
