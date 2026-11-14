import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { call, closeHarness, closing, lead, runFeed } from './support.mjs';

let run;

afterEach(() => closeHarness(run));

const IDS = ['S1', 'S2', 'S3', 'S4'];
const ESCAPE = String.fromCharCode(27);
const ELLIPSIS_GLYPH = String.fromCharCode(0x2026);
const visible = (text) => text.replaceAll(new RegExp(`${ESCAPE}\\[[0-9;]*m`, 'g'), '');
const feedOf = (events, terminal, env = {}, options = {}) => runFeed({ sessions: [{ closing: closing('batch_done', 1), events }], ids: IDS, terminal, env, options });
const feedLines = (lines) => lines.filter((line) => !line.startsWith('{') && !line.startsWith('== ') && line !== 'Working.');
const savedStream = (current) => readFileSync(join(current.harness.github.commonDir, 'autopilot', 'logs', 'session-S1.jsonl'), 'utf8');
const NO_COLOR = { NO_COLOR: '1' };
const tty = (columns) => ({ isTTY: true, columns });

test('TC-relay-feed-wrap-01 a Lead line is wrapped at spaces and every continuation repeats the leading whitespace', async () => {
  run = await feedOf([lead('  alpha bravo charlie delta echo foxtrot')], tty(20), NO_COLOR);
  assert.deepEqual(feedLines(run.lines), ['  alpha bravo', '  charlie delta echo', '  foxtrot']);
  assert.equal(feedLines(run.lines).join('').includes('...'), false);
  assert.equal(run.text.includes(ELLIPSIS_GLYPH), false);
});

test('TC-relay-feed-wrap-01 leading whitespace of none, two and four spaces is kept, each line of a text wraps on its own and blank lines are dropped', async () => {
  const words = 'one two three four five six seven eight nine ten';
  for (const pad of ['', '  ', '    ']) {
    run = await feedOf([lead(`${pad}${words}\n\n${pad}${words}`)], tty(20), NO_COLOR);
    const lines = feedLines(run.lines);
    assert.ok(lines.length >= 6, pad);
    assert.equal(lines.every((line) => line.length <= 20 && line.startsWith(pad) && !line.startsWith(`${pad} `) && !line.endsWith(' ') && line.trim() !== ''), true, pad);
    assert.equal(lines.map((line) => line.trim()).join(' '), `${words} ${words}`);
    await closeHarness(run);
  }
});

test('TC-relay-feed-wrap-02 a word wider than the terminal is broken at the width and one of exactly the width is kept', async () => {
  run = await feedOf([lead('x'.repeat(25)), lead('z'.repeat(10)), lead(`ab ${'y'.repeat(15)}`)], tty(10), NO_COLOR);
  assert.deepEqual(feedLines(run.lines), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5), 'z'.repeat(10), 'ab', 'y'.repeat(10), 'y'.repeat(5)]);
});

test('TC-relay-feed-wrap-02 a Cyrillic word is broken without splitting a letter', async () => {
  const word = String.fromCharCode(0x436).repeat(25);
  run = await feedOf([lead(word)], tty(10), NO_COLOR);
  assert.deepEqual(feedLines(run.lines), [word.slice(0, 10), word.slice(10, 20), word.slice(20)]);
});

test('TC-relay-feed-wrap-02 with a width of 3 or less, or not an integer, the text is printed whole', async () => {
  const text = 'alpha bravo charlie';
  for (const columns of [3, 2, 0, 10.5, '10', Number.NaN]) {
    run = await feedOf([lead(text)], tty(columns), NO_COLOR);
    assert.ok(feedLines(run.lines).includes(text), String(columns));
    await closeHarness(run);
  }
});

test('TC-relay-feed-wrap-03 tool, agent, header and footer lines are still cut with three dots while the Lead text wraps', async () => {
  run = await feedOf(
    [lead('x'.repeat(100)), call('Bash', { description: 'd'.repeat(60) }), call('Agent', { description: 'a'.repeat(60) }, {}, 'toolu_2')],
    tty(30),
    NO_COLOR,
  );
  const find = (needle) => run.lines.find((line) => line.includes(needle));
  assert.equal(find('Bash'), `  Bash: ${'d'.repeat(30 - '  Bash: '.length - 3)}...`);
  assert.equal(find('agent: '), `  agent: ${'a'.repeat(30 - '  agent: '.length - 3)}...`);
  for (const needle of ['== session 1', 'ended after']) {
    assert.equal(find(needle).length, 30, needle);
    assert.ok(find(needle).endsWith('...'), needle);
  }
  assert.deepEqual(run.lines.filter((line) => line.startsWith('x')), ['x'.repeat(30), 'x'.repeat(30), 'x'.repeat(30), 'x'.repeat(10)]);
  assert.equal(run.lines.filter((line) => !line.startsWith('{')).every((line) => line.length <= 30), true);
});

test('TC-relay-feed-wrap-04 with colours the wrapped lines are at most the width in visible letters and the cut header is exactly the width', async () => {
  const words = Array.from({ length: 5 }, (_, index) => String.fromCharCode(0x430 + index).repeat(8));
  run = await feedOf([lead(words.join(' '))], tty(20));
  const printed = run.lines.filter((line) => words.some((word) => visible(line).includes(word)));
  assert.equal(printed.length, 3);
  for (const line of printed) {
    assert.equal(Array.from(visible(line)).length <= 20, true, line);
    if (line.startsWith(ESCAPE)) assert.ok(line.endsWith(`${ESCAPE}[0m`));
  }
  assert.equal(printed.map(visible).join(' '), words.join(' '));
  const header = run.lines.find((line) => visible(line).startsWith('== session 1'));
  assert.equal(Array.from(visible(header)).length, 20);
});

test('TC-relay-feed-wrap-05 a secret is masked before the wrap, so it is never split across lines', async () => {
  run = await feedOf([lead('pw is hunter2-hunter2-x ok')], tty(20), { ...NO_COLOR, SUPABASE_OWNER_PASSWORD: 'hunter2-hunter2-x' });
  assert.ok(feedLines(run.lines).includes('pw is *** ok'));
  assert.equal(run.text.includes('hunter2'), false);
  assert.equal(run.text.includes('-x'), false);
});

test('TC-relay-feed-wrap-05 a secret with spaces is masked as one value and the count of masks matches the count of occurrences', async () => {
  run = await feedOf([lead('first two  word then another two  word here')], tty(20), { ...NO_COLOR, TELEGRAM_2FA_PASSWORD: 'two  word' });
  const lines = feedLines(run.lines);
  assert.equal(lines.join('\n').split('***').length - 1, 2);
  assert.equal(lines.some((line) => line.includes('two') || line.includes('word')), false);
  assert.equal(lines.every((line) => line.length <= 20), true);
});

test('TC-relay-feed-wrap-06 with the terminal unknown every Lead line is printed whole', async () => {
  const twelve = 'one two three four five six seven eight nine ten eleven twelve';
  for (const terminal of [{ isTTY: false, columns: 20 }, { isTTY: true, columns: undefined }]) {
    run = await feedOf([lead('x'.repeat(300)), lead(twelve)], terminal, NO_COLOR);
    const lines = feedLines(run.lines);
    assert.ok(lines.includes('x'.repeat(300)));
    assert.ok(lines.includes(twelve));
    await closeHarness(run);
  }
});

test('TC-relay-feed-wrap-06 with quiet the output holds the JSON event lines only, and the saved stream is the same wrapped or not', async () => {
  const events = [lead('word '.repeat(30).trim()), call('Bash', { description: 'list' })];
  const onlySession = (options) => runFeed({ sessions: [{ closing: closing('nothing_left', 0), events }], ids: IDS, terminal: tty(20), env: NO_COLOR, options, endWith: true });
  run = await onlySession({ quiet: true });
  assert.equal(run.lines.every((line) => line.startsWith('{')), true);
  assert.equal(run.text.includes('word word'), false);
  const quietStream = savedStream(run);
  await closeHarness(run);
  run = await onlySession();
  assert.equal(savedStream(run), quietStream);
  assert.ok(quietStream.includes('word '.repeat(30).trim()));
});
