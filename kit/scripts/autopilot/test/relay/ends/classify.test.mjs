import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { endOfExit } from '../../../relay/ends/classify.mjs';
import { leadReader } from '../../../relay/session/transcript.mjs';
import { lead, turnEnd, typed } from '../interactive/fake-window.mjs';
import { archived, costState, interrupted, lastPrompt, waitingTurn } from './support.mjs';

function stateAfter(entries) {
  const file = join(mkdtempSync(join(tmpdir(), 'ends-')), 'session.jsonl');
  writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  return leadReader(file)();
}

const BY_HAND = (code) => ({ byHand: true, why: `it was ended by hand in its window (exit ${code})` });
const KILLED = (code) => ({ byHand: false, why: `it exited with code ${code} without its closing line` });

test('TC-relay-session-ends-01 a cost-state after the last end of turn is an end by hand whatever the exit code', () => {
  const state = stateAfter([typed('the prompt'), ...waitingTurn(), costState(), lastPrompt(), costState()]);
  assert.deepEqual(endOfExit({ code: 1 }, state), BY_HAND(1));
  assert.deepEqual(endOfExit({ code: null }, state), BY_HAND(null));
});

test('TC-relay-session-ends-01 an exit code of 0 or 129 is an end by hand with nothing after the last turn', () => {
  const state = stateAfter([typed('the prompt'), ...waitingTurn()]);
  assert.deepEqual(endOfExit({ code: 0 }, state), BY_HAND(0));
  assert.deepEqual(endOfExit({ code: 129 }, state), BY_HAND(129));
});

test('TC-relay-session-ends-03 nothing after the last turn, or after the last assistant entry of a running turn, with any other code is a kill or a crash', () => {
  assert.deepEqual(endOfExit({ code: 1 }, stateAfter([typed('the prompt'), ...waitingTurn()])), KILLED(1));
  assert.deepEqual(endOfExit({ code: 1 }, stateAfter([typed('the prompt'), lead('Running a build.', 'tool_use')])), KILLED(1));
  assert.deepEqual(endOfExit({ code: null }, stateAfter([])), KILLED(null));
});

test('TC-relay-session-ends-03 a cost-state that a later turn follows, as in a resumed session, does not count', () => {
  const resumed = [typed('the prompt'), ...waitingTurn(), costState(), lastPrompt(), typed('go on'), lead('Running a build.', 'tool_use')];
  assert.deepEqual(endOfExit({ code: 1 }, stateAfter(resumed)), KILLED(1));
  assert.deepEqual(endOfExit({ code: 1 }, stateAfter([...resumed.slice(0, -1), interrupted()])), KILLED(1));
  assert.deepEqual(endOfExit({ code: 1 }, stateAfter([typed('the prompt'), costState(), lead('Done.'), turnEnd()])), KILLED(1));
});

test('TC-relay-session-ends-04 the reader marks the loss of Remote Control only on the informational entry with code 4090', () => {
  assert.equal(stateAfter([typed('the prompt'), ...waitingTurn(), archived()]).remoteControlLost, true);
  const other = { ...archived(), content: 'Auto mode lets Claude handle permission prompts automatically' };
  assert.equal(stateAfter([typed('the prompt'), other, typed('Remote Control disconnected (code 4090)')]).remoteControlLost, false);
});
