import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doneView } from '../../../../analyze/html/view/done/groups.mjs';
import { text as ru } from '../../../../service/texts.mjs';
import { build, fixture } from '../support.mjs';

const H = '#';
const BASE = fixture().tasks[7403];
const task = (extra) => ({ ...BASE, ...extra });
const TASKS = {
  7405: task({ outcome: 'merged', runShare: 0.05, pr: 815 }),
  7401: task({ outcome: 'merged', runShare: 0.3, rounds: 1, pr: 811 }),
  7402: task({ outcome: 'waiting', runShare: 0.1, sentBack: 1, pr: 812 }),
  7403: task({}),
  7404: task({}),
  unassigned: task({ runShare: 0.2 }),
};
const done = (html) => html.slice(html.indexOf(`<h2>${ru('reportDone')}</h2>`), html.indexOf('<details><summary>'));

test('TC-run-report-glance-14 the tasks are grouped by outcome with a count, sorted by share, the idle ones in a folded group', () => {
  const groups = doneView(TASKS);

  assert.deepEqual(groups.map((group) => [group.key, group.count, group.folded]), [['merged', 2, false], ['waiting', 1, false], ['idle', 2, true]]);
  assert.deepEqual(groups[0].rows.map((row) => row.key), ['7401', '7405']);
  assert.deepEqual(groups[1].rows.map((row) => row.key), ['7402']);
  assert.deepEqual(groups[2].rows.map((row) => row.key), ['7403', '7404']);
});

test('TC-run-report-glance-14 the page shows one table row per task with the pull request, rounds, questions and share', () => {
  const section = done(build(fixture({ tasks: TASKS })));

  assert.ok(section.includes(`<h3>${ru('reportDoneGroupMerged')} <span class="count">2</span></h3>`));
  assert.ok(section.indexOf('id="t-7401"') < section.indexOf('id="t-7405"'));
  const cells = [`${H}7401 Add rename`, 'PR 811', ru('reportOutcomeMerged'), '1', '0', '30%'].map((cell) => `<td data-label="[^"]*">${cell}</td>`).join('');
  assert.match(section, new RegExp(`<tr id="t-7401">${cells}</tr>`));
  assert.ok(section.includes(`<details class="group-done"><summary>${ru('reportDoneGroupIdle')} <span class="count">2</span></summary>`));
  const idle = section.slice(section.indexOf('<details class="group-done">'));
  assert.ok(idle.includes('id="t-7403"') && idle.includes('id="t-7404"'));
  assert.equal(section.includes('id="t-unassigned"'), false);
});

test('TC-run-report-glance-14 a group of twelve shows ten rows and the other two inside a details', () => {
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [String(7500 + index), task({ outcome: 'merged', runShare: (12 - index) / 100 })]));
  const section = done(build(fixture({ tasks: many })));
  const [shown, rest] = section.split('<details class="more">');

  assert.equal(shown.match(/<tr id=/g).length, 10);
  assert.equal(rest.match(/<tr id=/g).length, 2);
  assert.ok(rest.includes(`<summary>${ru('reportShowAll', { count: 2 })}</summary>`));
  assert.ok(rest.includes('id="t-7510"') && rest.includes('id="t-7511"'));
});
