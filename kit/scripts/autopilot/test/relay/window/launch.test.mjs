import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeArgs, startLine, windowEnv } from '../../../relay/window/launch.mjs';

test('the window environment drops the autopilot and the parent claude session variables and keeps the rest', () => {
  const env = windowEnv({
    PATH: 'p', USERPROFILE: 'u', AUTOPILOT_RELAY: '1', AUTOPILOT_API_URL: 'x', AUTOPILOT_API_TOKEN: 'y', autopilot_api_token: 'z',
    CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0', CLAUDE_PID: '9', CLAUDE_EFFORT: 'max', CLAUDE_CONFIG_DIR: 'c',
  });
  assert.deepEqual(env, { PATH: 'p', USERPROFILE: 'u', CLAUDE_CONFIG_DIR: 'c' });
});

test('the session runs interactive with Remote Control under its name, its id, auto permissions and the given settings', () => {
  assert.deepEqual(claudeArgs({ name: 'example-project spike 1', id: 'abc', prompt: 'Reply READY.', settings: 'S.json' }), [
    '--remote-control', 'example-project spike 1', '--session-id', 'abc', '--permission-mode', 'auto', '--settings', 'S.json', 'Reply READY.',
  ]);
});

test('the start line titles the window, waits for claude and exits with its code', () => {
  const line = startLine({ title: 'example-project spike 1', args: ['--remote-control', 'example-project spike 1', 'D:\\a b\\s.json', 'Reply READY.'] });
  assert.equal(line, 'start "example-project spike 1" /WAIT claude --remote-control "example-project spike 1" "D:\\a b\\s.json" "Reply READY." & exit !errorlevel!');
});

test('the start line refuses an argument cmd would rewrite', () => {
  for (const arg of ['say "hi"', '100%', 'a & b', 'a | b', 'wow!', 'two\nlines', 'a^b']) {
    assert.throws(() => startLine({ title: 'T', args: [arg] }), /cannot pass through cmd start/, arg);
  }
});
