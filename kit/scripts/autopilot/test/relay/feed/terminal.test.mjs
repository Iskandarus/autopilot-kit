import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { call, closeHarness, closing, lead, runFeed } from './support.mjs';

let run;

afterEach(() => closeHarness(run));

const IDS = ['S1', 'S2', 'S3', 'S4'];
const ESCAPE = String.fromCharCode(27);
const visible = (text) => text.replaceAll(new RegExp(`${ESCAPE}\\[[0-9;]*m`, 'g'), '');
const feedOf = (events, terminal, env = {}) => runFeed({ sessions: [{ closing: closing('batch_done', 1), events }], ids: IDS, terminal, env });
const feedLines = (lines) => lines.filter((line) => !line.startsWith('{'));

test('TC-relay-live-view-05 a Lead line wider than the terminal is wrapped, a tool line is cut to its width with three dots, one of exactly the width is kept', async () => {
  const exact = 'e'.repeat(40);
  run = await feedOf(
    [lead('x'.repeat(100)), lead(`${'y'.repeat(60)}\nshort\n${exact}`), call('Bash', { description: 'd'.repeat(60) })],
    { isTTY: true, columns: 40 },
    { NO_COLOR: '1' },
  );
  const lines = feedLines(run.lines);
  assert.deepEqual(lines.filter((line) => line.startsWith('x')), ['x'.repeat(40), 'x'.repeat(40), 'x'.repeat(20)]);
  assert.deepEqual(lines.filter((line) => line.startsWith('y')), ['y'.repeat(40), 'y'.repeat(20)]);
  assert.ok(lines.includes('short'));
  assert.ok(lines.includes(exact));
  const tool = lines.find((line) => line.includes('Bash'));
  assert.equal(tool.length, 40);
  assert.ok(tool.endsWith('...'));
  assert.equal(lines.every((line) => line.length <= 40), true);
  assert.equal(run.text.includes(String.fromCharCode(0x2026)), false);
});

test('TC-relay-live-view-05 with the width unknown the lines are printed whole', async () => {
  run = await feedOf([lead('x'.repeat(300))], { isTTY: false, columns: 40 });
  assert.ok(feedLines(run.lines).includes('x'.repeat(300)));
});

test('TC-relay-live-view-06 on a terminal the header, the footer and the agent lines are coloured, and the cut counts the visible width', async () => {
  run = await feedOf([lead('plain text'), call('Agent', { description: 'Write the tests', model: 'sonnet' }), call('Bash', { description: 'z'.repeat(80) })], { isTTY: true, columns: 40 });
  const lines = feedLines(run.lines);
  const find = (needle) => lines.find((line) => line.includes(needle));
  for (const needle of ['== session 1', 'Write the tests', 'ended after']) assert.ok(find(needle).includes(`${ESCAPE}[`), needle);
  assert.equal(lines.every((line) => visible(line).length <= 40), true);
  assert.ok(visible(find('Bash')).endsWith('...'));
  assert.equal(visible(find('Bash')).length, 40);
});

test('TC-relay-live-view-06 without a terminal, or with NO_COLOR set, the output holds no escape', async () => {
  const events = [lead('plain text'), call('Agent', { description: 'Write the tests' })];
  run = await feedOf(events, { isTTY: false });
  assert.equal(run.text.includes(ESCAPE), false);
  await closeHarness(run);
  run = await feedOf(events, { isTTY: true, columns: 80 }, { NO_COLOR: '1' });
  assert.equal(run.text.includes(ESCAPE), false);
  assert.match(run.text, /Write the tests/);
});
