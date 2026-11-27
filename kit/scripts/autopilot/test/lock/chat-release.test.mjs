import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanupStep } from '../../relay/clear/cleanup.mjs';
import { replacePriority } from '../../process-tree/priority.mjs';
import { runRelay } from '../../relay.mjs';
import { startJournal } from '../../run/journal.mjs';
import { logStep } from '../../run/events.mjs';
import { CHAT, RELAY, lockText, readLock, renewChatLock, takeLock } from '../../service/lock.mjs';

const MINUTE = 60 * 1000;

replacePriority({ set: () => {} });

function project() {
  const root = mkdtempSync(join(tmpdir(), 'chat-release-'));
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  const stateDir = join(root, '.autopilot');
  mkdirSync(stateDir);
  startJournal(root);
  return { root, stateDir, lockFile: join(stateDir, 'lock.json') };
}

function stubAnalyzer(root, body) {
  const path = join(root, 'stub-analyzer.mjs');
  writeFileSync(path, body);
  return [process.execPath, path];
}

const sentAnalyzer = (root) => stubAnalyzer(root, "console.log(JSON.stringify({ ok: true, sent: true }));\n");
const failingAnalyzer = (root) => stubAnalyzer(root, "console.error('no network');\nprocess.exit(1);\n");

test('TC-release-chat-lock-01 cleanup in the editor chat sends the report and removes the chat lock, so the relay takes it at once', async () => {
  const { root, stateDir, lockFile } = project();
  assert.equal(takeLock(stateDir, CHAT).ok, true);

  const result = await cleanupStep({ root, stateDir, analyzer: sentAnalyzer(root), relay: null }, ['abc123']);

  assert.equal(result.ok, true);
  assert.equal(existsSync(lockFile), false);
  const entries = [];
  const code = await runRelay({ root, stateDir, halted: true, log: (entry) => entries.push(entry), terminal: { isTTY: false } });
  assert.equal(code, 0);
  assert.equal(entries.some((entry) => entry.event === 'locked'), false);
});

test('TC-release-chat-lock-02 run_finished in the editor chat removes the chat lock and still reports the logs; a relay lock stays', () => {
  const { root, stateDir, lockFile } = project();
  assert.equal(takeLock(stateDir, CHAT).ok, true);

  const result = logStep({ root, stateDir, relay: null }, ['run_finished', '{}']);

  assert.equal(result.ok, true);
  assert.equal(typeof result.logsRemoved, 'number');
  assert.equal(existsSync(lockFile), false);

  const other = project();
  takeLock(other.stateDir, RELAY);
  const before = readFileSync(other.lockFile, 'utf8');
  logStep({ root: other.root, stateDir: other.stateDir, relay: 'relay-1' }, ['run_finished', '{}']);
  assert.equal(readFileSync(other.lockFile, 'utf8'), before);
});

test('TC-release-chat-lock-03 the relay lock of a live process is never released, while a chat lock of another pid is', async () => {
  const { root, stateDir, lockFile } = project();
  assert.equal(takeLock(stateDir, RELAY).ok, true);
  const before = readFileSync(lockFile, 'utf8');

  await cleanupStep({ root, stateDir, analyzer: sentAnalyzer(root), relay: null }, ['abc123']);
  const other = project();
  takeLock(other.stateDir, RELAY);
  const otherBefore = readFileSync(other.lockFile, 'utf8');
  logStep({ root: other.root, stateDir: other.stateDir, relay: null }, ['run_finished', '{}']);

  assert.equal(readFileSync(lockFile, 'utf8'), before);
  assert.equal(readLock(stateDir).holder, RELAY);
  assert.equal(readFileSync(other.lockFile, 'utf8'), otherBefore);

  const third = project();
  writeFileSync(third.lockFile, JSON.stringify({ holder: CHAT, pid: 99999, at: new Date().toISOString() }));
  await cleanupStep({ root: third.root, stateDir: third.stateDir, analyzer: sentAnalyzer(third.root), relay: null }, ['abc123']);
  assert.equal(existsSync(third.lockFile), false);
});

test('TC-release-chat-lock-04 cleanup under a relay session or with a failed report keeps the chat lock', async () => {
  const { root, stateDir, lockFile } = project();
  assert.equal(takeLock(stateDir, CHAT).ok, true);
  const before = readFileSync(lockFile, 'utf8');

  const refused = await cleanupStep({ root, stateDir, analyzer: sentAnalyzer(root), relay: 'relay-1' }, ['abc123']);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /relay session does not run cleanup/);
  assert.equal(readFileSync(lockFile, 'utf8'), before);

  const failed = await cleanupStep({ root, stateDir, analyzer: failingAnalyzer(root), relay: null }, ['abc123']);
  assert.equal(failed.ok, false);
  assert.equal(failed.kind, 'report_failed');
  assert.equal(readFileSync(lockFile, 'utf8'), before);
});

test('TC-release-chat-lock-05 a chat lock renewed at 119 minutes keeps the relay out until 120 minutes after the renewal, with the first pid', () => {
  const { stateDir } = project();
  const start = Date.parse('2026-11-19T10:00:00.000Z');
  takeLock(stateDir, CHAT, { pid: 7, now: start });

  assert.equal(renewChatLock(stateDir, start + 119 * MINUTE).ok, true);
  assert.equal(readLock(stateDir).pid, 7);

  const kept = takeLock(stateDir, RELAY, { pid: 4242, now: start + 121 * MINUTE });
  assert.equal(kept.ok, false);
  assert.equal(kept.lock.holder, CHAT);
  assert.equal(takeLock(stateDir, RELAY, { pid: 4242, now: start + 239 * MINUTE - 1000 }).ok, false);
  assert.equal(takeLock(stateDir, RELAY, { pid: 4242, now: start + 239 * MINUTE + 1000 }).ok, true);
});

test('TC-release-chat-lock-06 the relay locked line names the editor chat, its age and when it lapses; a relay lock keeps the old wording', async () => {
  const { root, stateDir, lockFile } = project();
  writeFileSync(lockFile, JSON.stringify({ holder: CHAT, pid: 7, at: '2026-11-19T10:00:00.000Z' }));
  const now = Date.parse('2026-11-19T10:30:00.000Z');
  const entries = [];

  const code = await runRelay({ root, stateDir, now: () => now, log: (entry) => entries.push(entry), terminal: { isTTY: false } });

  assert.equal(code, 0);
  const locked = entries.find((entry) => entry.event === 'locked');
  assert.match(locked.reason, /editor chat/);
  assert.match(locked.reason, /30 min/);
  assert.match(locked.reason, /2026-11-19T12:00:00\.000Z/);
  assert.equal(lockText({ holder: RELAY, pid: 5, at: '2026-11-19T10:00:00.000Z' }), 'the relay holds the autopilot lock (pid 5, since 2026-11-19T10:00:00.000Z)');
});

test('TC-chat-lock-test-stable-01 the editor chat lock is still held at a fake 10:30Z whatever the machine clock says', async () => {
  const { root, stateDir, lockFile } = project();
  writeFileSync(lockFile, JSON.stringify({ holder: CHAT, pid: 7, at: '2026-11-19T10:00:00.000Z' }));
  const now = Date.parse('2026-11-19T10:30:00.000Z');
  const entries = [];
  const realDateNow = Date.now;
  Date.now = () => Date.parse('2030-01-01T00:00:00.000Z');

  try {
    await runRelay({ root, stateDir, now: () => now, log: (entry) => entries.push(entry), terminal: { isTTY: false } });
  } finally {
    Date.now = realDateNow;
  }

  assert.equal(entries.filter((entry) => entry.event === 'locked').length, 1);
});

test('TC-chat-lock-test-stable-02 the relay judges a chat lock by its own clock, not the machine clock', async () => {
  const { root, stateDir, lockFile } = project();
  const longAgo = Date.parse('2020-01-01T10:00:00.000Z');
  writeFileSync(lockFile, JSON.stringify({ holder: CHAT, pid: 7, at: new Date(longAgo).toISOString() }));
  const entries = [];

  await runRelay({ root, stateDir, now: () => longAgo + 30 * MINUTE, log: (entry) => entries.push(entry), terminal: { isTTY: false } });
  assert.equal(entries.filter((entry) => entry.event === 'locked').length, 1);

  const later = project();
  const at = Date.now();
  writeFileSync(later.lockFile, JSON.stringify({ holder: CHAT, pid: 7, at: new Date(at).toISOString() }));
  const laterEntries = [];
  await runRelay({ root: later.root, stateDir: later.stateDir, halted: true, now: () => at + 121 * MINUTE, log: (entry) => laterEntries.push(entry), terminal: { isTTY: false } });
  assert.equal(laterEntries.some((entry) => entry.event === 'locked'), false);
});
