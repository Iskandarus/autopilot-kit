import '../../test/support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { agentTranscripts, closingEntry, kindOf, lastEntries, longestGap, projectFolder, readEntries, repliedWith, shapeOf, shapesByKind, transcriptPath } from './transcript.mjs';

const assistant = (text, timestamp, extra = {}) => ({ type: 'assistant', timestamp, isSidechain: false, message: { role: 'assistant', content: [{ type: 'text', text }] }, ...extra });
const CLOSING = '{"status":"batch_done","handedOver":0,"agentsRunning":0}';

test('the transcript of a session is under the project folder named for the working directory', () => {
  assert.equal(projectFolder('D:\\Programming\\tgrm-wt\\ops-relay-remote-control-spike'), 'D--Programming-tgrm-wt-ops-relay-remote-control-spike');
  assert.equal(transcriptPath('D:\\a_b', 'id-1', 'H'), join('H', '.claude', 'projects', 'D--a-b', 'id-1.jsonl'));
});

test('entries are read line by line, skipping a torn last line, and a missing file reads as none', () => {
  const folder = mkdtempSync(join(tmpdir(), 'probe-transcript-'));
  const path = join(folder, 's.jsonl');
  writeFileSync(path, `${JSON.stringify({ type: 'user' })}\n${JSON.stringify({ type: 'assistant' })}\n{"type":"assi`);
  assert.deepEqual(readEntries(path).map((e) => e.type), ['user', 'assistant']);
  assert.deepEqual(readEntries(join(folder, 'none.jsonl')), []);
});

test('the agent transcripts are the agent files under the session folder', () => {
  const home = mkdtempSync(join(tmpdir(), 'probe-home-'));
  const folder = join(home, '.claude', 'projects', 'D--w', 'sid', 'subagents');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'agent-a1.jsonl'), '');
  writeFileSync(join(folder, 'agent-a1.meta.json'), '');
  assert.deepEqual(agentTranscripts('D:\\w', 'sid', home), [join(folder, 'agent-a1.jsonl')]);
  assert.deepEqual(agentTranscripts('D:\\w', 'other', home), []);
});

test('a shape keeps the keys and the kind fields and replaces every other value by its type', () => {
  const entry = { type: 'assistant', uuid: 'u', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }], usage: null } };
  assert.deepEqual(shapeOf(entry), { type: 'assistant', uuid: 'string', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'string' } }], usage: 'null' } });
});

test('the kind of an entry names its type, subtype and first tool block', () => {
  assert.equal(kindOf({ type: 'assistant', message: { content: [{ type: 'text', text: 'a' }, { type: 'tool_use', name: 'Agent' }] } }), 'assistant:tool_use:Agent');
  assert.equal(kindOf({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }), 'user:tool_result');
  assert.equal(kindOf({ type: 'user', message: { content: 'reply PONG' } }), 'user:string');
  assert.equal(kindOf({ type: 'system', subtype: 'turn_duration' }), 'system:turn_duration');
  assert.equal(kindOf({ type: 'attachment', attachment: { type: 'queued_command' } }), 'attachment:queued_command');
  assert.deepEqual(Object.keys(shapesByKind([assistant('a', 't'), assistant('b', 't'), { type: 'system', subtype: 'x' }])), ['assistant:text', 'system:x']);
});

test('the longest gap is between the two entries furthest apart in time', () => {
  const gap = longestGap([assistant('a', '2026-10-26T10:00:00Z'), { type: 'x' }, assistant('b', '2026-10-26T10:01:00Z'), assistant('c', '2026-10-26T10:06:00Z')]);
  assert.deepEqual(gap, { ms: 5 * 60000, from: '2026-10-26T10:01:00.000Z', to: '2026-10-26T10:06:00.000Z' });
});

test('the closing entry is the last main assistant entry whose text ends in the closing line, never an agent one', () => {
  const first = assistant(`done\n${CLOSING}`, 't1');
  const agent = assistant(CLOSING, 't2', { isSidechain: true });
  assert.equal(closingEntry([first, agent, assistant('later text', 't3')]), first);
  assert.equal(closingEntry([assistant('no line', 't')]), null);
});

test('a reply is found by its whole word in a main assistant entry', () => {
  const entries = [assistant('ALREADY there', 't1'), assistant('READY', 't2')];
  assert.equal(repliedWith(entries, 'READY'), entries[1]);
  assert.equal(repliedWith([assistant('READY', 't', { isSidechain: true })], 'READY'), null);
});

test('the last entries are summed up by time, kind, side chain and a short text', () => {
  assert.deepEqual(lastEntries([assistant('a', 't1'), assistant(`x  ${'y'.repeat(300)}`, 't2')], 1), [{ at: 't2', kind: 'assistant:text', sidechain: false, text: `x ${'y'.repeat(158)}` }]);
});
