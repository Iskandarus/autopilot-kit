// A real interactive relay session leaves no process and no window once it closes: the case TC-relay-remote-control-06.
// Needs Windows and a signed-in claude, about 2 minutes and a few hundred tokens, then:
//   AUTOPILOT_LIVE_CLAUDE=1 node --test scripts/autopilot/live/window/relay-session.test.mjs
// Without AUTOPILOT_LIVE_CLAUDE, or off Windows, it skips. The session runs in the main folder through the relay's interactive runner and window host,
// with the relay's settings and every AUTOPILOT_* variable removed, so it neither acts as the autopilot nor reaches the service, and with the variables of a parent claude session
// removed as well, so it runs the same when the test is started from inside one; the evidence is printed.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { runFolder } from '../../run/journal.mjs';
import { runInteractiveSession, windowName } from '../../relay/session/interactive.mjs';
import { closingLine } from '../../relay/session/run.mjs';
import { transcriptsOf } from '../../relay/session/transcript.mjs';
import { hostedWindows } from '../../relay/window/hosted.mjs';
import { windowEnv } from '../../relay/window/launch.mjs';
import { bornAfter, brief, hostOf, pseudoConsoles, sameProcess, snapshot, treeOf, windowsOf } from '../../process-tree/table/processes.mjs';
import { git } from '../../shell.mjs';
import { readEntries, textOf } from './transcript.mjs';

const SKIP = !process.env.AUTOPILOT_LIVE_CLAUDE ? 'set AUTOPILOT_LIVE_CLAUDE=1 to run a real claude session' : process.platform !== 'win32' && 'needs Windows';
const CLOSING = '{"status":"nothing_left","handedOver":0,"agentsRunning":0}';
const PROMPT = `Reply with exactly this line and nothing else: ${CLOSING}`;
const GONE_WITHIN_MS = 30 * 1000;
const IDLE_MS = 3 * 60 * 1000;
const TERMINAL = 'WindowsTerminal.exe';

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function recordingHost() {
  const folder = mkdtempSync(join(tmpdir(), 'autopilot-windows-'));
  const host = hostedWindows({ folder });
  const seen = {};
  const open = (spec) => {
    seen.baseline = snapshot();
    const window = host.open(spec);
    return {
      ...window,
      async end() {
        const list = snapshot();
        const tree = treeOf(list, window.root);
        const terminals = bornAfter(list, seen.baseline, window.startedAt - 1000, TERMINAL);
        seen.tree = brief(tree);
        seen.terminals = brief(terminals);
        seen.host = hostOf(pseudoConsoles(), seen.tree, terminals);
        seen.owners = [...tree, ...terminals];
        seen.windows = windowsOf(seen.owners, spec.title);
        seen.endedAt = Date.now();
        seen.end = await window.end();
        return seen.end;
      },
    };
  };
  return { seen, open, folder };
}

async function firstTimeWhen(check, until) {
  for (;;) {
    if (check()) return Date.now();
    if (Date.now() > until) return null;
    await pause(1000);
  }
}

test('TC-relay-remote-control-06 a real session closes with its line and its window, its claude and its whole tree are gone within 30 s', { skip: SKIP, timeout: 8 * 60 * 1000 }, async (t) => {
  const main = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], import.meta.dirname));
  const id = randomUUID();
  const env = windowEnv(process.env);
  const host = recordingHost();
  t.after(() => {
    try {
      rmSync(host.folder, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      console.warn(`The folder ${host.folder} is left behind: ${error.code}`);
    }
  });

  const session = await runInteractiveSession({ root: main, name: windowName({ number: 1, kind: 'live', id }), host, idleMs: IDLE_MS, env }, id, PROMPT);

  const transcript = transcriptsOf(main, id).main;
  const closingEntry = readEntries(transcript).findLast((entry) => entry.type === 'assistant' && !entry.isSidechain && closingLine(textOf(entry)));
  const closingAt = Date.parse(closingEntry?.timestamp ?? '');
  const until = (Number.isFinite(closingAt) ? closingAt : Date.now()) + GONE_WITHIN_MS;
  const noSessionAt = await firstTimeWhen(() => !snapshot().some((p) => p.commandLine.includes(id)), until);
  const terminal = host.seen.host?.terminal ?? null;
  const terminalGoneAt = terminal ? await firstTimeWhen(() => !snapshot().some((p) => sameProcess(p, terminal)), until) : null;
  const open = () => windowsOf(host.seen.owners, host.seen.windows[0]?.title ?? id).filter((w) => host.seen.windows.some((seen) => seen.handle === w.handle));
  const windowsGoneAt = await firstTimeWhen(() => open().length === 0, until);
  const survivors = brief(snapshot().filter((p) => (host.seen.tree ?? []).some((t) => sameProcess(p, t))));
  const kept = join(runFolder(main), 'logs', `session-${id}.jsonl`);
  console.log(JSON.stringify({
    id, cut: session.cut, why: session.why, closing: session.closing, closingAt: closingEntry?.timestamp ?? null,
    endedAfterClosingMs: host.seen.endedAt - closingAt, noSessionAfterClosingMs: noSessionAt && noSessionAt - closingAt,
    tree: host.seen.tree, end: host.seen.end, windows: host.seen.windows, windowsGoneAfterClosingMs: windowsGoneAt && windowsGoneAt - closingAt, terminalsBorn: host.seen.terminals, host: host.seen.host?.reason, terminalGoneAfterClosingMs: terminalGoneAt && terminalGoneAt - closingAt, survivors, kept,
  }, null, 2));

  assert.equal(session.cut, false, session.why);
  assert.equal(JSON.stringify(session.closing), CLOSING);
  assert.ok(Number.isFinite(closingAt), 'the closing entry carries a timestamp');
  assert.notEqual(noSessionAt, null, 'a process with the session id in its command line was still alive 30 s after the closing entry');
  assert.ok(host.seen.tree.length > 1, 'the tree was recorded before the end');
  assert.deepEqual(survivors, []);
  assert.ok(host.seen.windows.length > 0, 'no window of the session was seen before the end');
  assert.notEqual(windowsGoneAt, null, 'a window of the session was still open 30 s after the closing entry');
  if (host.seen.terminals.length > 0) {
    assert.ok(terminal, `a Windows Terminal was born after the launch and none is attributed to the session: ${host.seen.host.reason}`);
    assert.notEqual(terminalGoneAt, null, `Windows Terminal ${terminal.pid} was still alive 30 s after the closing entry`);
  }
  assert.deepEqual(readFileSync(kept), readFileSync(transcript));
});
