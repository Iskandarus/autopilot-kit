import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { text as ru } from '../../service/texts.mjs';
import { analyzeBuilt, buildRun } from './attribution-support.mjs';

const begin = (issue, worktree, branch) => ({ event: 'begin', issue, branch, worktree });
const round = (issue, kind) => ({ event: 'round', issue, kind });
const lead = [{ type: 'user', message: { role: 'user', content: 'Run.' } }];

const rowOf = (report, task) => report.split('\n').find((line) => line.startsWith(`| ${task} |`)).split(' | ').map((cell) => cell.replace(/^\| | \|$/g, ''));

test('TC-round-cap-06 the rounds of a task are its round events, not its author agents', () => {
  const run = buildRun({
    events: [begin(7301, 'D:/wt/ops-a', 'ops/a'), begin(7302, 'D:/wt/ops-b', 'ops/b'), round(7301, 'review'), round(7301, 'qa')],
    agents: [
      { id: 'a1', role: 'ops', folders: { 'D:/wt/ops-a': 1 } },
      { id: 'a2', role: 'fixer', folders: { 'D:/wt/ops-a': 1 } },
      { id: 'a3', role: 'ops', folders: { 'D:/wt/ops-a': 1 } },
      { id: 'a4', role: 'ops', folders: { 'D:/wt/ops-b': 1 } },
    ],
    lead,
  });

  const { metrics, md, html } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7301'].rounds, 2);
  assert.equal(metrics.tasks['7302'].rounds, 0);
  assert.deepEqual(rowOf(md, '7301').slice(-3), ['2', '3', '0']);
  assert.deepEqual(rowOf(md, '7302').slice(-3), ['0', '1', '0']);
  assert.match(html, /<td>7301<\/td>(?:<td>[^<]*<\/td>)*<td>2<\/td><td>3<\/td><td>0<\/td><\/tr>/);
  assert.match(html, /<td>7302<\/td>(?:<td>[^<]*<\/td>)*<td>0<\/td><td>1<\/td><td>0<\/td><\/tr>/);
});

const ask = (issue, question, decisions) => ({ event: 'ask', issue, question, ...(decisions ? { decisions } : {}) });

test('TC-decide-after-answers-05 the report counts the questions per task and lists the ones asked over a decision sharing their words', () => {
  const run = buildRun({
    events: [ask(7012, 'Keep the name?'), ask(7012, 'Which colour?'), ask(7013, 'Ship the build unsigned?', ['Ship only signed builds'])],
    lead,
  });

  const { metrics, md, html } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7012'].questions, 2);
  assert.equal(metrics.tasks['7013'].questions, 1);
  assert.equal(rowOf(md, '7012').at(-4), '2');
  assert.equal(rowOf(md, '7013').at(-4), '1');
  assert.match(md, /^- Questions to the owner: 3$/m);
  assert.deepEqual(metrics.repeatedQuestions, [{ task: '7013', question: 'Ship the build unsigned?', decisions: ['Ship only signed builds'] }]);
  assert.match(md, /## Questions that may repeat a decision\n\n.*\n.*\n\| 7013 \| Ship the build unsigned\? \| Ship only signed builds \|/);
  assert.match(html, new RegExp(`<summary>${ru('reportTableRepeats')}</summary>`));

  const plain = analyzeBuilt(buildRun({ events: [ask(7012, 'Keep the name?')], lead }));

  assert.equal(plain.md.includes('Questions that may repeat a decision'), false);
});
