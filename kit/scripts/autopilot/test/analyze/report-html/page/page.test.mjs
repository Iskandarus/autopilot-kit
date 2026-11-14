import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { test } from 'node:test';
import { text as ru } from '../../../../service/texts.mjs';
import { build, withoutLimits } from '../support.mjs';

const H = '#';

const svgs = (html) => [...html.matchAll(/<svg[\s\S]*?<\/svg>/g)].map((match) => match[0]);
const labels = (svg) => [...svg.matchAll(/<text class="lbl"[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
const shown = (svg) => [...svg.matchAll(/<text class="val"[^>]*>([^<]*)<\/text>/g)].map((match) => match[1]);
const descOf = (svg) => svg.match(/<desc[^>]*>([^<]*)<\/desc>/)[1];
const sessionBlocks = (html) => [...html.matchAll(/<details class="session" id="(s-[a-z0-9]+)"[\s\S]*?<\/details>/g)];

test('TC-run-report-glance-08 three session blocks come latest first, each with its date, time, duration and Russian end', () => {
  const html = build();
  const blocks = sessionBlocks(html);

  assert.deepEqual(blocks.map((block) => block[1]), ['s-cccccccc', 's-bbbbbbbb', 's-aaaaaaaa']);
  const wants = [
    [ru('reportWhen', { when: '2026-10-31 09:10' }), ru('reportDuration', { count: 50 }), ru('captionReasonStopped')],
    [ru('reportWhen', { when: '2026-10-19 08:00' }), ru('reportDuration', { count: 45 }), ru('captionReasonNothingLeft')],
    [ru('reportWhen', { when: '2026-10-18 17:53' }), ru('reportDuration', { count: 150 }), ru('captionReasonBatch')],
  ];
  blocks.forEach((block, index) => wants[index].forEach((want) => assert.ok(block[0].includes(want), want)));
  assert.ok(html.indexOf('id="s-cccccccc"') < html.indexOf('<section><h2>' + ru('reportCharts')));
});

test('TC-run-report-glance-08 the block of a session holds the row of its agent with the figures and the data attributes', () => {
  const [, , a] = sessionBlocks(build());

  assert.ok(a[0].includes('<li class="agent" data-id="k1" data-role="ops" data-task="7401" data-tokens="50000" data-share="0.3" data-requests="5">'));
  const cell = (key, value) => `<small>${ru(key)}</small><b>${value}</b>`;
  assert.ok(a[0].includes('<span class="role">ops</span>'));
  for (const [key, value] of [['reportAgentModel', 'claude-sonnet-5-5'], ['reportAgentTokens', '50.0 K'], ['reportAgentShare', '30%'], ['reportAgentCost', '$4.20'], ['reportAgentRequests', '5']]) assert.ok(a[0].includes(cell(key, value)), key);
});

test('TC-run-report-glance-08 the session that handed lists its tasks with their titles and pull requests', () => {
  const [c] = sessionBlocks(build());

  assert.ok(c[0].includes(`<b>${H}7401 Add rename</b>`));
  assert.ok(c[0].includes('PR 811'));
});

test('TC-run-report-glance-08 the four charts keep their title and description and link their bars to a session or a task', () => {
  const html = build();
  const [line, week, roles, tasks] = svgs(html);

  assert.equal(svgs(html).length, 4);
  assert.match(line, /<polyline/);
  for (const svg of [line, week, roles, tasks]) {
    assert.match(svg, /<title id="[a-z]+-t">[^<]+<\/title>/);
    assert.match(svg, /<desc id="[a-z]+-d">[^<]+<\/desc>/);
  }
  for (const svg of [week, roles, tasks]) {
    assert.equal(svg.match(/class="bar"/g).length, labels(svg).length);
    assert.equal(shown(svg).length, labels(svg).length);
  }
  assert.deepEqual(labels(week), ['2026-10-18 17:53', '2026-10-19 08:00', '2026-10-31 09:10']);
  assert.deepEqual(shown(week), ['30%', '12%', '40%']);
  assert.equal(descOf(week), '2026-10-18 17:53: 30%; 2026-10-19 08:00: 12%; 2026-10-31 09:10: 40%');
  assert.deepEqual([...week.matchAll(/<a href="([^"]*)"/g)].map((match) => match[1]), ['#s-aaaaaaaa', '#s-bbbbbbbb', '#s-cccccccc']);
  assert.deepEqual(labels(roles), ['ops', 'lead']);
  assert.deepEqual(shown(roles), ['69%', '31%']);
  assert.deepEqual(labels(tasks), [`${H}7401 Add rename`, `${H}7402 Fix lock`]);
  assert.deepEqual([...tasks.matchAll(/<a href="([^"]*)"/g)].map((match) => match[1]), ['#t-7401', '#t-7402']);
  assert.ok(html.includes('<tr id="t-7401">'));
});

test('TC-run-report-glance-08 the bars are as long as their share of the largest one', () => {
  const [, week] = svgs(build());
  const widths = [...week.matchAll(/class="bar" x="0" y="\d+" width="(\d+)"/g)].map((match) => Number(match[1]));

  assert.deepEqual(widths, [Math.round(30 / 40 * 290), Math.round(12 / 40 * 290), 290]);
});

test('TC-run-report-glance-08 with no limit samples the charts show the shares of the run and say so', () => {
  const html = build(withoutLimits());
  const [, week, , tasks] = svgs(html);

  assert.ok(week.includes(`<title id="week-t">${ru('reportChartWeekRun')}</title>`));
  assert.deepEqual(shown(week), ['60%', '10%', '30%']);
  assert.ok(tasks.includes(`<title id="tasks-t">${ru('reportChartTasksRun')}</title>`));
  assert.ok(html.includes(ru('reportNoteLimits')));
});

test('TC-run-report-glance-08 the page has one inline script that compiles, one style and loads nothing from the network', () => {
  const html = build();

  assert.equal(html.match(/<script/g).length, 1);
  assert.equal(html.match(/<style>/g).length, 1);
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  for (const forbidden of ['src=', 'href="http', '@import', 'url(http', 'fetch(', 'XMLHttpRequest', '<link']) assert.equal(html.includes(forbidden), false, forbidden);
});

test('TC-run-report-glance-08 the page works without the script: the controls are hidden until it runs and every block is in the markup', () => {
  const html = build();

  assert.ok(html.includes('<div class="controls" hidden>'));
  assert.ok(html.includes('data-filter="role" data-value="ops"'));
  assert.equal(html.match(/<li class="agent"/g).length, 4);
  assert.ok(html.includes(`<details class="group" id="s-none" data-handed="0"><summary><span class="when">${ru('reportNoSession')}</span>`));
});
