import { MOST_LOST, noticeLength } from '../../../../owner/plan/notices/measure.mjs';
import { noticesOf } from '../../../../owner/plan/notices/split.mjs';
import { arrivesWhole, serviceLength } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const NO_ROOM = { message: 'The head of a notice leaves no room for its text, so nothing was sent.' };
const PIECES = ['`', '``', '```', '```js\n', '\n```\n', '`a`', '&', '<b>', '\n', '\n\n', ' ', 'word ', '\u{1f600}', '\u0430'.repeat(40), 'x'.repeat(300)];

const numbered = (title) => (part, parts) => `${title} ${part}/${parts}\n\n`;

/** The same row of numbers under 1 for the same `seed`. */
function rowOf(seed) {
  let value = seed;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

function mixed(seed, count) {
  const next = rowOf(seed);
  return Array.from({ length: count }, () => PIECES[Math.floor(next() * PIECES.length)]).join('');
}

test('the measure of a notice is never below the length the service comes to nor below the raw one', () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const notice = mixed(seed, 60);
    const measured = noticeLength(notice);
    assert.ok(measured >= serviceLength(notice) && measured >= [...notice].length, JSON.stringify(notice));
  }
});

test('the measure never falls by more than the split counts on when the last character goes', () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const notice = mixed(seed, 12);
    for (let end = 1; end <= notice.length; end += 1) {
      const fall = noticeLength(notice.slice(0, end)) - noticeLength(notice.slice(0, end - 1));
      assert.ok(fall <= MOST_LOST, JSON.stringify(notice.slice(0, end)));
    }
  }
});

test('any mix of fences, spans and emoji goes in whole notices whose parts joined are the text', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const text = mixed(seed, 500);
    const headOf = numbered(seed % 2 ? 'plan' : 'plan ``` `a');
    const notices = noticesOf(text, headOf);
    assert.ok(notices.every((notice) => arrivesWhole(notice) && notice.isWellFormed()), `seed ${seed}`);
    assert.equal(notices.map((notice, index) => notice.slice(headOf(index + 1, notices.length).length)).join(''), text, `seed ${seed}`);
  }
});

test('no part ends inside an emoji when code spans before it take the room', () => {
  for (let spans = 200; spans < 230; spans += 1) {
    const notices = noticesOf(`${'`a`,'.repeat(spans)}${'\u{1f600}'.repeat(1500)}`, numbered('plan'));
    assert.ok(notices.length > 1 && notices.every((notice) => arrivesWhole(notice) && notice.isWellFormed()), `${spans} spans`);
  }
});

test('a part does not end at a line break where its fence, left open, uncovers the code spans it swallowed', () => {
  const spans = '`a` '.repeat(600);
  const text = `\`\`\`${spans}\nb\`\`\`${'x'.repeat(2000)}`;

  const notices = noticesOf(text, numbered('plan'));

  assert.ok(notices.every(arrivesWhole));
  assert.ok(notices[0].includes('b```x'));
});

test('a text of ten parts and more has room for the wider numbers in every head', () => {
  const text = '&'.repeat(14_000);
  const headOf = numbered('plan');

  const notices = noticesOf(text, headOf);

  assert.ok(notices.length > 9);
  assert.ok(notices.every(arrivesWhole));
  assert.deepEqual(notices.map((notice) => notice.split('\n')[0]), notices.map((_, index) => headOf(index + 1, notices.length).trim()));
});

test('a head that leaves room for one character gives a notice for each, and one that leaves less is refused', () => {
  const filled = (room) => () => 'x'.repeat(3900 - room);

  assert.equal(noticesOf('&&&', filled(5)).length, 3);
  for (const [text, room] of [['&&&', 4], ['x', 0], ['', -1]]) assert.throws(() => noticesOf(text, filled(room)), NO_ROOM);
});

test('a head longer alone than in parts is refused rather than sent cut', () => {
  assert.throws(() => noticesOf('x', (part, parts) => (parts === 1 ? 'x'.repeat(3900) : '')), NO_ROOM);
});
