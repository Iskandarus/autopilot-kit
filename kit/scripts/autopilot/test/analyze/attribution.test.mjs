import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { attribute } from '../../analyze/attribute/attribute.mjs';
import { parseJournal } from '../../analyze/read/journal.mjs';
import { parseSources } from '../../analyze/read/sources.mjs';
import { caption } from '../../analyze/report.mjs';
import { text as ru } from '../../service/texts.mjs';
import { SESSION, analyzeBuilt, buildRun, taskOfAgents } from './attribution-support.mjs';

const begin = (issue, worktree, branch) => ({ event: 'begin', issue, branch, worktree });
const agent = (id, prompt, folders = {}) => ({ id, role: 'ops', firstPrompt: prompt, folders });
const hash = (number) => `#${number}`;
const main = { 'd:/programming/main': 4 };

function attributed(agents, { journal = '', events = [] } = {}) {
  const parsed = parseJournal(journal);
  const result = attribute(agents, { tasks: parsed.tasks, events, sources: parseSources(journal) });
  return Object.fromEntries(result.map((entry) => [entry.id, entry.task]));
}

test('TC-analyze-by-worktree-02 an agent counts under the task of the worktree its transcript records, ahead of the journal line, and the methods add up to the agents', () => {
  const run = buildRun({
    journal: '## State\n\n### 7502 Second task\n- branch: ops/b\n- agent: a1 | ops | sonnet | 2026-10-20T09:00:00Z | 1\n',
    events: [begin(7501, 'D:/wt/ops-a', 'ops/a'), begin(7502, 'D:/wt/ops-b', 'ops/b')],
    agents: [
      { id: 'a1', folders: { 'd:\\wt\\ops-a\\app': 10, 'D:/wt/ops-b': 2 } },
      { id: 'a2', prompt: 'Look around.', folders: { 'd:\\main': 3 } },
    ],
  });

  const { metrics } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7501'].agents, 1);
  assert.equal(metrics.tasks['7502'].agents, 0);
  assert.deepEqual(metrics.attribution, { worktree: 1, journal: 0, prompt: 0, unassigned: 1 });
  assert.equal(Object.values(metrics.attribution).reduce((total, count) => total + count, 0), 2);
});

test('TC-analyze-by-worktree-03 kept agents of a cleared session are attributed by their folders through the journal and history lines on every run, and an old record still loads', () => {
  const record = (id, rest) => ({ id, role: 'ops', messages: [], interruptions: 0, skippedLines: 0, firstPrompt: 'Work.', ...rest });
  const run = buildRun({
    journal: '## State\n\n### 280 Components\n- worktree: D:/x/flutter-c\n\n### 290 Third\n- agent: k3 | ops | sonnet | 2026-10-20 | 1\n',
    history: '## Session 1\n\n- 257: begin docs/relay-trial (D:/x/docs-relay-trial)\n',
    kept: {
      [SESSION]: [
        record('k1', { folders: { 'd:/x/docs-relay-trial/docs': 5, 'd:/programming/main': 9 } }),
        record('k2', { folders: { 'd:/x/flutter-c': 3 } }),
        record('k3', {}),
        record('k4', { firstPrompt: 'Handle issue 296 now.' }),
      ],
    },
  });

  const first = analyzeBuilt(run).metrics;
  const second = analyzeBuilt(run).metrics;

  assert.deepEqual(taskOfAgents(first), { 257: 1, 280: 1, 290: 1, 296: 1 });
  assert.deepEqual(first.attribution, { worktree: 2, journal: 1, prompt: 1, unassigned: 0 });
  assert.deepEqual(second.tasks, first.tasks);
  assert.deepEqual(second.attribution, first.attribution);
  assert.deepEqual(JSON.parse(readFileSync(run.keptFile, 'utf8'))[SESSION][0].folders, { 'd:/x/docs-relay-trial/docs': 5, 'd:/programming/main': 9 });
  assert.deepEqual(JSON.parse(readFileSync(run.keptFile, 'utf8'))[SESSION][2].folders, {});
});

test('TC-analyze-by-worktree-04 an agent of the main folder is attributed by the journal line, else by the issue its prompt names, never by a bare number', () => {
  const journal = '## State\n\n- 293: author m1 | ops | sonnet\n';
  const events = [
    { event: 'ready', issue: 7401, pr: 55 },
    { event: 'merged', issue: 55, pr: 99 },
    begin(7501, 'D:/x/ops-a', 'ops/a'),
    begin(7502, 'D:/x/ops-b', 'ops/b'),
  ];
  const agents = [
    agent('m1', 'Help.', main),
    agent('m2', 'Issue 296 needs a review.', main),
    agent('m3', `Please check issue ${hash(296)}.`, main),
    agent('m4', `Review PR ${hash(55)} please.`, main),
    agent('m5', 'Work in D:\\x\\ops-a\\ and report.', main),
    agent('m6', 'Check the branch ops/b and report.', main),
    agent('m7', 'See 74011 for more.', main),
    agent('m8', '7401', main),
  ];

  const result = attributed(agents, { journal, events });

  assert.deepEqual(result, { m1: '293', m2: '296', m3: '296', m4: '7401', m5: '7501', m6: '7502', m7: 'unassigned', m8: 'unassigned' });
});

test('TC-analyze-by-worktree-04 a hash number counts only when it is a known issue', () => {
  const events = [{ event: 'ready', issue: 7401, pr: 55 }];

  const result = attributed([agent('h1', `Fix ${hash(7401)} today.`), agent('h2', `Fix ${hash(8800)} today.`)], { events });

  assert.deepEqual(result, { h1: '7401', h2: 'unassigned' });
});

test('TC-analyze-by-worktree-05 an agent that names nothing is listed with its description in the metrics and both reports, and the caption stays the same', () => {
  const prompt = `\n\n  Tidy <b>the</b> docs & ${'x'.repeat(200)}\nSecond line.`;
  const run = buildRun({ agents: [{ id: 'u1', role: 'docs', prompt, folders: { 'd:/programming/main': 2 } }] });

  const { metrics, md, html } = analyzeBuilt(run);

  const description = prompt.trim().split('\n')[0].trim().slice(0, 100);
  assert.equal(description.length, 100);
  assert.equal(metrics.tasks.unassigned.agents, 1);
  assert.deepEqual(metrics.unassignedAgents, [{ id: 'u1', role: 'docs', description }]);
  assert.match(md, /## Unassigned agents/);
  assert.ok(md.includes(`| u1 | docs | ${description} |`));
  assert.match(html, /Tidy &lt;b&gt;the&lt;\/b&gt; docs &amp; x/);
  assert.doesNotMatch(html, /Tidy <b>/);
  assert.equal(caption(metrics), caption({ ...metrics, unassignedAgents: [] }));
  assert.doesNotMatch(caption(metrics), /Tidy/);
});

test('TC-analyze-by-worktree-05 the list heading is absent when every agent has a task', () => {
  const run = buildRun({ events: [begin(7501, 'D:/wt/ops-a', 'ops/a')], agents: [{ id: 'a1', folders: { 'd:/wt/ops-a': 2 } }] });

  const { md, html } = analyzeBuilt(run);

  assert.doesNotMatch(md, /Unassigned agents/);
  assert.doesNotMatch(html, new RegExp(ru('reportTableUnassigned')));
});

test('TC-analyze-by-worktree-06 the worktree with the most lines decides, a name matches a whole segment, the main folder is never a task, and a tie goes to the earlier begin', () => {
  const events = [
    begin(7501, 'D:/wt/ops-a', 'ops/a'),
    begin(7503, 'D:/wt/ops-ab', 'ops/ab'),
    begin(7504, 'D:/wt/ops-c', 'ops/c'),
    begin(7505, 'D:/wt/ops-d', 'ops/d'),
  ];
  const agents = [
    agent('f1', 'Go.', { 'd:/wt/ops-a/app': 6, 'd:/wt/ops-ab': 5, 'd:/programming/main': 1 }),
    agent('f2', 'Go.', { 'd:/programming/main': 3, 'd:/wt/ops-a': 2 }),
    agent('f3', 'Go.', { 'd:/wt/ops-d': 4, 'd:/wt/ops-c': 4 }),
    agent('f4', 'Go.', { 'd:/wt/ops-abc': 9 }),
    agent('f5', 'Go.', { 'd:/programming/main': 7 }),
  ];

  const first = attributed(agents, { events });
  const second = attributed([...agents].reverse(), { events });

  assert.deepEqual(first, { f1: '7501', f2: '7501', f3: '7504', f4: 'unassigned', f5: 'unassigned' });
  assert.deepEqual(second, first);
});

test('TC-analyze-by-worktree-06 a repeated begin of a worktree for another issue is decided by the latest, for the same issue it counts once', () => {
  const same = [begin(7501, 'D:/wt/ops-a', 'ops/a'), begin(7501, 'D:/wt/ops-a', 'ops/a'), begin(7502, 'D:/wt/ops-b', 'ops/b')];
  const moved = [begin(7501, 'D:/wt/ops-a', 'ops/a'), begin(7502, 'D:/wt/ops-a', 'ops/a')];

  assert.deepEqual(attributed([agent('t1', 'Go.', { 'd:/wt/ops-a': 3, 'd:/wt/ops-b': 3 })], { events: same }), { t1: '7501' });
  assert.deepEqual(attributed([agent('t2', 'Go.', { 'd:/wt/ops-a': 1 })], { events: moved }), { t2: '7502' });
});

test('TC-analyze-by-worktree-07 a name in a prompt matches only as a whole name, and an explicit issue beats a worktree, a branch or a pull request it also names', () => {
  const events = [begin(7601, 'D:/x/ops-a', 'ops/a'), begin(7602, 'D:/x/ops-ab', 'ops/ab'), { event: 'ready', issue: 7603, pr: 56 }];
  const prompts = {
    p1: String.raw`Worktree D:\x\ops-ab\app`,
    p2: 'branch ops/ab',
    p3: 'branch xops/a',
    p4: 'Worktree D:/x/ops-a1',
    p5: 'Worktree D:/x/ops-a_b',
    p6: 'branch ops/a1',
    p7: `Issue ${hash(7602)}, worktree D:/x/ops-a`,
    p8: `pull request ${hash(56)} (issue 7601)`,
    p9: `PR ${hash(7601)}`,
    p10: 'Worktree D:/x/ops-a. Read',
    p11: 'D:/x/ops-a.txt',
  };

  const result = attributed(Object.entries(prompts).map(([id, prompt]) => agent(id, prompt, main)), { events });

  assert.deepEqual(result, { p1: '7602', p2: '7602', p3: 'unassigned', p4: 'unassigned', p5: 'unassigned', p6: 'unassigned', p7: '7602', p8: '7601', p9: 'unassigned', p10: '7601', p11: 'unassigned' });
});
