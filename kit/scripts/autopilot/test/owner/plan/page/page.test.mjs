process.env.TZ = 'Asia/Tashkent';
import { DECISION, LEAD, LIMIT, RU_PARTS, S1, S2, T, T1, T2, TRADE_OFF, W1, W2, russianText } from '../card/support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { bodyOf, flat, foldedIn, itemsIn, markedIn, pageWorld, textOf } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { projectName } from '../../../../config/active.mjs';
import { longText } from '../../../../owner/plan/page/markup.mjs';
import { text } from '../../../../service/texts.mjs';

const TAGS = ['html', 'head', 'meta', 'title', 'style', 'body', 'main', 'div', 'p', 'h1', 'h2', 'h3', 'details', 'summary', 'b', 'span', 'ul', 'li', 'code'];
const ATTRIBUTES = ['lang', 'charset', 'name', 'content', 'class'];
const HOSTILE = '<script>alert(1)</script> </style> <img src=http://x/y> " onload="x &amp; `a<b`';

let world;

afterEach(async () => {
  await world?.close();
  world = null;
});

const hostile = (value) => `${value} ${HOSTILE}`;
const hostileBlock = ({ points, ...sentence }) => ({ ...Object.fromEntries(Object.entries(sentence).map(([key, value]) => [key, hostile(value)])), points: points.map(hostile) });

const GIVEN = russianText(SOURCE, {
  title: hostile(T),
  plan: Object.fromEntries(Object.entries(RU_PARTS).map(([part, value]) => [part, hostile(value)])),
  tasks: { 501: { title: hostile(T1), doneWhen: hostile(W1) }, 502: { title: hostile(T2), doneWhen: hostile(W2) } },
  short: { lead: hostile(LEAD), 'Trade-offs': hostileBlock(TRADE_OFF), Decisions: hostileBlock(DECISION), Limits: hostileBlock(LIMIT), tasks: { 501: hostileBlock(S1), 502: hostileBlock(S2) } },
});

const asRead = (value) => flat(value.split('\n').map((line) => line.replace(/^\s*- (?:\[[ x]\] )?/, '')).join(' ').replaceAll('`', ''));

function assertInOrder(shown, texts) {
  let from = 0;
  for (const wanted of texts) {
    const at = shown.indexOf(wanted, from);
    assert.notEqual(at, -1, `${wanted} is not after the texts before it`);
    from = at + wanted.length;
  }
}

test('TC-plan-as-page-02 the page of a plan holds every given text as text, in the order of the interface, folded, with nothing that runs or loads', async () => {
  world = await pageWorld();

  assert.equal((await world.send('--propose', GIVEN)).ok, true);

  const [{ html }] = world.files();
  const { short, plan, tasks } = GIVEN;
  const meta = text('planPageMeta', { project: projectName(), plan: 500, tasks: 2 });
  const shortTexts = (block) => [block.outcome ?? block.sentence, ...block.points].map(asRead);
  const parts = ['Implementation', 'Limits', 'Decisions', 'Trade-offs'];
  assertInOrder(textOf(bodyOf(html)), [
    meta,
    asRead(GIVEN.title),
    asRead(short.lead),
    ...[501, 502].flatMap((number) => [`${number}. ${asRead(tasks[number].title)}`, ...shortTexts(short.tasks[number])]),
    ...['Trade-offs', 'Decisions', 'Limits'].flatMap((part) => shortTexts(short[part])),
    ...parts.map((part) => asRead(plan[part])),
    ...[501, 502].flatMap((number) => [`${number}. ${asRead(tasks[number].title)}`, asRead(tasks[number].doneWhen)]),
  ]);

  const folded = foldedIn(html);
  assert.equal(folded.length, 6);
  assert.equal(html.match(/<details/g).length, 6);
  const blocks = [...[501, 502].map((number) => [short.tasks[number], `${number}. ${asRead(tasks[number].title)}`]), [short['Trade-offs'], text('planPageTradeOffs')], [short.Decisions, text('planPageDecisions')], [short.Limits, text('planPageLimits')]];
  for (const [index, [block, name]] of blocks.entries()) {
    assert.equal(textOf(folded[index].summary), `${name} ${asRead(block.outcome ?? block.sentence)}`);
    assert.deepEqual(itemsIn(folded[index].inside), block.points.map(asRead));
  }
  const [implementation] = folded[5].inside.split('<h3>').slice(1);
  assert.equal(itemsIn(implementation).length, 80);
  assert.ok(!html.includes('[ ]'));
  assert.equal(markedIn(html), null);

  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(([, style]) => style);
  assert.equal(styles.length, 1);
  assert.ok(styles[0].includes('prefers-color-scheme'));
  assert.doesNotMatch(styles[0], /url\(|@import/);
  const found = [...html.replace(styles[0], '').matchAll(/<\/?([^\s>]+)([^>]*)>/g)].filter(([tag]) => tag !== '<!doctype html>');
  assert.deepEqual([...new Set(found.map(([, tag]) => tag))].filter((tag) => !TAGS.includes(tag)), []);
  const attributes = found.flatMap(([, , rest]) => rest.replace(/"[^"]*"/g, '').split(/[\s=]+/).filter(Boolean));
  assert.deepEqual([...new Set(attributes)].filter((name) => !ATTRIBUTES.includes(name)), []);
  assert.ok(html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.ok(html.includes('<code>a&lt;b</code>'));
});

const LINES = [
  { name: 'an indented item and a ticked one', given: '- one\n  - [x] two', html: '<ul>\n<li>one</li>\n<li>two</li>\n</ul>' },
  { name: 'lines that are no items, their indent kept', given: '1. one\n   two\n\n- three', html: '<p class="text">1. one\n   two</p>\n<ul>\n<li>three</li>\n</ul>' },
  { name: 'a link that looks like a box', given: '- [x](y)', html: '<ul>\n<li>[x](y)</li>\n</ul>' },
  { name: 'a backtick left open and a code span over two lines', given: 'a ` b\n`c\nd`', html: '<p class="text">a ` b\n`c\nd`</p>' },
  { name: 'CRLF line ends', given: '- one\r\n- two', html: '<ul>\n<li>one</li>\n<li>two</li>\n</ul>' },
];

for (const { name, given, html } of LINES) {
  test(`the full text of a plan shows ${name}`, () => {
    assert.equal(longText(given), html);
  });
}
