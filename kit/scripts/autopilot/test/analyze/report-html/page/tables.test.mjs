import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shortTokens } from '../../../../analyze/html/format.mjs';
import { tables } from '../../../../analyze/report.mjs';
import { text as ru } from '../../../../service/texts.mjs';
import { afterDetails, between, build, fixture } from '../support.mjs';

const folded = (html) => html.replace(/<details[\s\S]*?<\/details>/g, '').replace(/<table class="done">[\s\S]*?<\/table>/g, '');
const tableOf = (html, key) => between(html, `<summary>${ru(key)}</summary>`, '</details>');

test('TC-run-report-glance-10 every row of every table is in the page, found by its first cell, zero rows included', () => {
  const metrics = fixture();
  const html = build(metrics);

  for (const { title, rows } of tables(metrics)) {
    assert.ok(rows.length > 0);
    for (const row of rows) assert.ok(html.includes(`<tr><td>${row[0]}</td>`), `${title}: ${row[0]}`);
  }
  for (const first of ['7403', '7404', 'unassigned', 'z0']) assert.ok(html.includes(`<tr><td>${first}</td>`), first);
  assert.ok(tableOf(html, 'reportTablePerTask').includes('<td>n/a</td>'));
  assert.equal(folded(html).includes('<table'), false);
});

test('TC-run-report-glance-10 token counts print short', () => {
  assert.equal(shortTokens(2542001654), '2.54 B');
  assert.equal(shortTokens(64600000), '64.6 M');
  assert.equal(shortTokens(1500), '1.5 K');
  assert.equal(shortTokens(999), '999');
  assert.equal(shortTokens(null), 'n/a');
  const html = build();
  assert.ok(tableOf(html, 'reportTablePerModel').includes('<td>2.54 B</td><td>1.5 K</td><td>999</td><td>64.6 M</td>'));
  assert.equal(html.includes('2542001654'), false);
});

test('TC-run-report-glance-10 the bookkeeping figures sit only inside details, not in the head or the tiles', () => {
  const html = build();
  const top = html.slice(0, html.indexOf('<details>'));

  for (const hidden of [ru('reportFactSkipped'), ru('reportFactUnpriced'), 'x-model', ru('reportFactAttribution'), '1, 2, 3, 4']) {
    assert.equal(top.includes(hidden), false, hidden);
    assert.ok(afterDetails(html).includes(hidden), hidden);
  }
  assert.ok(afterDetails(html).includes(`<dt>${ru('reportFactSkipped')}</dt><dd>4</dd>`));
  assert.equal(html.includes('44%'), false);
});
