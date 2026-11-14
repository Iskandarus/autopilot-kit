import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { text as ru } from '../../../../service/texts.mjs';
import { build, fixture, withoutLimits } from '../support.mjs';

const lineSvg = (html) => html.match(/<svg[^>]*aria-labelledby="limits-t limits-d"[\s\S]*?<\/svg>/)[0];
const polylines = (svg) => [...svg.matchAll(/<polyline class="line l(\d)" points="([^"]*)" fill="none"><title>([^<]*)<\/title><\/polyline>/g)];

test('TC-run-report-glance-13 the page draws one polyline per series with a title, and a description listing the points', () => {
  const svg = lineSvg(build());
  const lines = polylines(svg);

  assert.deepEqual(lines.map((line) => line[1]), ['1', '2']);
  assert.deepEqual(lines.map((line) => line[2].split(' ').length), [4, 4]);
  assert.ok(lines[0][3].startsWith(`${ru('reportSeriesWeek')}: 2026-10-18 18:00: 10%; 2026-10-18 20:00: 25%`));
  assert.ok(lines[1][3].includes('2026-10-31 09:30: 10%'));
  assert.match(svg, /<title id="limits-t">[^<]+<\/title><desc id="limits-d">[^<]*2026-10-18 18:00 10%[^<]*2026-10-31 09:30 5%[^<]*<\/desc>/);
});

test('TC-run-report-glance-13 the drop of the reset is a point lower than the one before it, and the axes are labelled', () => {
  const svg = lineSvg(build());
  const weekly = polylines(svg)[0][2].split(' ').map((pair) => Number(pair.split(',')[1]));

  assert.ok(weekly[3] > weekly[2]);
  for (const label of ['0%', '50%', '100%', '10-18', '10-31', ru('reportSeriesWeek'), ru('reportSeries5h')]) assert.ok(svg.includes(`>${label}</text>`), label);
});

test('TC-run-report-glance-13 with no samples the page draws the weekly series from the sessions and names it so', () => {
  const metrics = { ...withoutLimits(), sessions: fixture().sessions };
  const svg = lineSvg(build(metrics));

  assert.equal(polylines(svg).length, 1);
  assert.ok(svg.includes(ru('reportChartLimitsSessions')));
});

test('TC-run-report-glance-13 with neither samples nor session use the chart says there is no data', () => {
  const svg = lineSvg(build(withoutLimits()));

  assert.equal(polylines(svg).length, 0);
  assert.ok(svg.includes(ru('reportNoData')));
});

test('TC-optional-five-hour-window-04 the session line of the page names only the week when the session has no 5-hour figure', () => {
  const metrics = fixture();
  const html = build({ ...metrics, sessions: metrics.sessions.map((row) => ({ ...row, used5h: null })) });

  assert.ok(html.includes(ru('reportSessionMetaWeek', { model: 'claude-opus-5-5', handed: 1, week: '30%' })));
  assert.equal(html.includes(ru('reportSessionMeta', { model: 'claude-opus-5-5', handed: 1, five: ru('captionUnknownValue'), week: '30%' })), false);
});

test('TC-optional-five-hour-window-04 the session line of the page keeps both windows when the session has both', () => {
  assert.ok(build().includes(ru('reportSessionMeta', { model: 'claude-opus-5-5', handed: 1, five: '31%', week: '30%' })));
});
