// A project whose origin/main lets the session merge, or not: a real temporary repository, the fake GitHub with the tasks in roadmap order, the fake service, plans agreed by a record on their parent and cards proposed through the plan step, and next run on it.

import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { steps } from '../../../skill.mjs';
import { committedRepo, sandboxConfig } from '../../config/support.mjs';
import { ON, gitIn } from '../../owner/merge/step/support.mjs';
import { fileOf } from '../../owner/plan/card/support.mjs';
import { russianFor } from '../../owner/plan/chat/support.mjs';
import { AGREED_AT, D1, parentBody, planText, sha256 } from '../../owner/plan/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { ROLES, bodyOf } from '../next-action/support.mjs';

export const PRESSED_AT = '2026-12-21T09:30:00Z';
export const NEXT_ON = { review: false, next: true };
export const NO_PLAN = { code: 'noPlan', state: 'open' };
export const NO_CASES = { cases: null, files: ['app/lib/'] };

const slugOf = (number) => `t-${number}`;
const LISTS = ['reopened', 'todo', 'backlog', 'blocked', 'inFlight'];

/** The body of task `number` with a file and a slug of its own, D1 as its Done when and test cases, unless `parts` say otherwise. */
export const bodyFor = (number, parts = {}) => bodyOf({ slug: slugOf(number), files: [`app/lib/f${number}.dart`], doneWhen: D1, ...parts });

/** The record that agrees version 1 of the usual Plan with `tasks` as `bodyFor` writes them. */
const recordOf = (tasks) => ['Plan agreed: version 1', 'By: the owner in the chat', 'At: 2026-12-21 14:30 (09:30 UTC)', `Plan: ${sha256(planText())}`, ...tasks.map((number) => `Task: ${number} core/${slugOf(number)} ${sha256(D1)}`)].join('\n');

const worlds = [];

afterEach(async () => {
  for (const close of worlds.splice(0)) await close();
});

/** The world of `tasks`, `[number, {status, parent, labels, parts, ...issue}]` in roadmap order, with `agreed` the tasks of each parent whose plan is agreed as version 1; `merges` is what origin/main says of them. */
export async function planWorld({ tasks, agreed = {}, merges = true, flow = { review: false, next: false }, atOnce = 3, ...github }) {
  const root = committedRepo(mkdtempSync(join(TEMP, 'next-plan-')), { 'autopilot.config.json': JSON.stringify({ ...sandboxConfig(), autoMerge: { ...ON, enabled: merges } }) });
  gitIn(root, 'branch', '-q', '-M', 'main');
  gitIn(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const parents = Object.fromEntries(tasks.filter(([, { parent }]) => parent).map(([number, { parent }]) => [number, parent]));
  const parentIssues = [...new Set([...Object.values(parents), ...Object.keys(agreed).map(Number)])].map((number) => [number, { state: 'OPEN', labels: [], title: `Plan ${number}`, body: parentBody() }]);
  const taskIssues = tasks.map(([number, { status, parent, parts, ...issue }]) => [number, { state: 'OPEN', labels: [], title: `Task ${number}`, body: bodyFor(number, parts), ...issue }]);
  const service = await fakeService({ rows: tasks.map(([issue]) => ({ issue, title: `Task ${issue}`, status: 'todo' })) });
  const previous = useConfig({ ...config(), roles: ROLES, tasks: { atOnce }, flow });
  const model = fakeGitHub({
    realGit: true,
    issues: Object.fromEntries([...parentIssues, ...taskIssues]),
    parents,
    board: Object.fromEntries(tasks.map(([number, { status = 'Todo' }]) => [number, status])),
    ...github,
  });
  for (const [parent, numbers] of Object.entries(agreed)) {
    const body = recordOf(numbers);
    model.comments.push({ issue: Number(parent), body, text: body });
  }
  worlds.push(async () => {
    useConfig(previous);
    await service.close();
  });
  const context = { root, stateDir: join(root, '.autopilot'), service: { ...service.client(), sendFile: async () => 'missing' }, clock: fakeClock(), now: () => AGREED_AT };
  const propose = (plan, ...files) => steps.plan(context, [String(plan), '--propose', ...files]);
  return {
    root,
    stateDir: context.stateDir,
    client: context.service,
    service,
    github: model,
    async next() {
      const answer = await steps.next(context);
      assert.notEqual(answer.ok, false, answer.reason);
      return answer;
    },
    async propose(plan) {
      const { source } = await propose(plan);
      const russian = fileOf(russianFor(source));
      const { source: { texts } } = await propose(plan, '--ru-file', russian);
      return propose(plan, '--ru-file', russian, '--judged', fileOf({ texts, same: true, why: 'Both say the same.' }));
    },
    decline: (plan) => service.addEvent('plan_declined', { at: PRESSED_AT, data: { plan } }),
    agree(plan) {
      service.state.agreedPlans.push({ plan, version: 1, tasks: service.state.plans.at(-1).tasks, agreed_at: PRESSED_AT });
      return service.addEvent('plan_agreed', { at: PRESSED_AT, data: { plan, version: 1 } });
    },
  };
}

export const rowsOf = (answer) => LISTS.flatMap((list) => answer[list] ?? []);
export const rowOf = (answer, number) => rowsOf(answer).find(({ issue }) => issue === number);
export const numbersOf = (rows) => rows.map(({ issue }) => issue);
/** The marks of the rows an answer shows, by issue, undefined for a row with none. */
export const marksOf = (answer) => Object.fromEntries(rowsOf(answer).map(({ issue, unplanned }) => [issue, unplanned]));
