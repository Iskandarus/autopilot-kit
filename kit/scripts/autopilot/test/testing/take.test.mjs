import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { TESTERS_PER_GROUP } from '../../parallel/testing/groups.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { at, advanceMain, branchOf, eventsOf, fileOf, gitIn, headOf, patchIdAt, testerRepos, writeEvents } from './support.mjs';

const BOTH = ['desktop', 'mobile'];
const PR = 55;

let repos;
let service;
let github;
let context;

const queued = (issue, hour, needs) => ({ ts: at(hour), event: 'test_queue', issue, needs });
const passed = (issue, group, hour) => ({ ts: at(hour), event: 'qa', issue, group, result: 'pass', head: headOf(repos, issue), patchId: patchIdAt(repos, issue, headOf(repos, issue)) });

async function arrange(issues, { board, testOn = {}, agents = {}, events = () => [], bodies = {} }) {
  repos = testerRepos(issues);
  writeEvents(repos, ...events());
  service = await fakeService({ rows: issues.map((issue) => ({ issue, title: `Task ${issue}`, status: 'readytest' })) });
  github = fakeGitHub({ realGit: true, board, testOn, agents, issues: bodies, pulls: { [PR]: { branch: branchOf(issues[0]), head: headOf(repos, issues[0]), closes: [issues[0]] } } });
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
}

afterEach(async () => {
  await service?.close();
});

const take = (group) => steps['test-take'](context, [group]);
const done = (group, issue, result) => steps['test-done'](context, [group, String(issue), result]);
const ofEvent = (name) => eventsOf(repos).filter((event) => event.event === name);

for (const [group, left] of [['desktop', 'Mobile'], ['mobile', 'Desktop']]) {
  test(`TC-testers-take-tasks-01 ${group} takes a Both card, and after its pass with nobody else on it the card waits in Ready for test with ${left} left`, async () => {
    await arrange([7401], { board: { 7401: 'Ready for test' }, testOn: { 7401: 'Both' }, events: () => [queued(7401, '10', BOTH)] });

    const taken = await take(group);

    assert.deepEqual(taken, { ok: true, issue: 7401, head: headOf(repos, 7401) });
    assert.equal(github.board.get(7401), 'In test');
    assert.equal(github.agents.get(7401), `qa-${group}`);

    const finished = await done(group, 7401, 'pass');

    assert.equal(finished.ok, true);
    assert.equal(github.board.get(7401), 'Ready for test');
    assert.equal(github.testOn.get(7401), left);
    assert.equal(github.agents.has(7401), false);
    const qa = ofEvent('qa');
    assert.equal(qa.length, 1);
    assert.deepEqual({ issue: qa[0].issue, group: qa[0].group, result: qa[0].result, head: qa[0].head }, { issue: 7401, group, result: 'pass', head: taken.head });
  });
}

test('TC-testers-take-tasks-02 both groups take one card, the Agent field follows them, and after the last pass ready takes it with no new review', async () => {
  await arrange([7402, 7403], { board: { 7402: 'Ready for test', 7403: 'Ready for test' }, testOn: { 7402: 'Both', 7403: 'Desktop' }, events: () => [queued(7402, '09', BOTH), queued(7403, '10', ['desktop'])] });

  const desktop = await take('desktop');
  const mobile = await take('mobile');

  assert.deepEqual([desktop.issue, mobile.issue], [7402, 7402]);
  assert.equal(mobile.head, desktop.head);
  assert.equal(github.agents.get(7402), 'qa-both');
  assert.equal(TESTERS_PER_GROUP, 1);
  assert.deepEqual(await take('desktop'), { ok: true, taken: null });
  assert.equal(github.board.get(7403), 'Ready for test');
  assert.equal(github.agents.has(7403), false);

  await done('desktop', 7402, 'pass');

  assert.equal(github.board.get(7402), 'In test');
  assert.equal(github.agents.get(7402), 'qa-mobile');
  assert.equal(github.testOn.get(7402), 'Mobile');

  await done('mobile', 7402, 'pass');

  assert.equal(github.testOn.has(7402), false);
  assert.equal(github.board.get(7402), 'In review');
  assert.equal(github.agents.get(7402), 'flutter');
  assert.deepEqual(await steps.ready(context, ['7402', String(PR), 'Summary']), { ok: true });
  assert.deepEqual(ofEvent('review'), []);
});

const [A, B, C, D] = [7431, 7432, 7433, 7434];

function arrangeQueue() {
  return arrange([A, B, C, D], {
    board: { [A]: 'Ready for test', [B]: 'Ready for test', [C]: 'Ready for test', [D]: 'Ready for test' },
    testOn: { [A]: 'Both', [B]: 'Mobile', [C]: 'Desktop', [D]: 'Desktop' },
    events: () => [queued(C, '09', ['desktop']), queued(A, '10', BOTH), queued(B, '11', BOTH), passed(B, 'desktop', '11'), queued(D, '12', BOTH), passed(D, 'mobile', '12')],
  });
}

async function takeAndPass(group) {
  const taken = await take(group);
  if (taken.issue) await done(group, taken.issue, 'pass');
  return taken.issue ?? taken.taken;
}

test('TC-testers-take-tasks-03 mobile takes the half-checked card first, then the older untouched one, and never a card for Desktop only', async () => {
  await arrangeQueue();

  assert.deepEqual([await takeAndPass('mobile'), await takeAndPass('mobile'), await takeAndPass('mobile')], [B, A, null]);
  assert.equal(github.board.get(C), 'Ready for test');
  assert.equal(github.testOn.get(C), 'Desktop');
  assert.equal(ofEvent('test_take').some((event) => event.issue === C), false);
});

test('TC-testers-take-tasks-03 desktop takes the half-checked card first, then the untouched ones in the order they arrived', async () => {
  await arrangeQueue();

  assert.deepEqual([await takeAndPass('desktop'), await takeAndPass('desktop'), await takeAndPass('desktop')], [D, C, A]);
});

test('TC-testers-take-tasks-03 an empty queue answers taken null and changes no card', async () => {
  await arrange([7435], { board: { 7435: 'In review' }, agents: { 7435: 'flutter' } });

  assert.deepEqual(await take('desktop'), { ok: true, taken: null });
  assert.equal(github.board.get(7435), 'In review');
  assert.equal(github.agents.get(7435), 'flutter');
  assert.deepEqual(ofEvent('test_take'), []);
});

test('TC-testers-take-tasks-03 a card whose branch conflicts with origin/main goes to Todo with a conflict round and the next card is handed out', async () => {
  const [X, Y] = [7436, 7437];
  await arrange([X, Y], { board: { [X]: 'Ready for test', [Y]: 'Ready for test' }, testOn: { [X]: 'Desktop', [Y]: 'Desktop' }, events: () => [queued(X, '09', ['desktop']), queued(Y, '10', ['desktop'])] });
  const before = headOf(repos, X);
  advanceMain(repos, fileOf(X), 'main line\n');

  const taken = await take('desktop');

  assert.equal(taken.issue, Y);
  assert.equal(github.board.get(X), 'Todo');
  assert.ok(github.issues[X].labels.includes('reopened'));
  assert.deepEqual(ofEvent('round').map(({ issue, kind }) => ({ issue, kind })), [{ issue: X, kind: 'conflict' }]);
  assert.equal(headOf(repos, X), before);
  assert.equal(gitIn(repos.worktrees[X], 'status', '--porcelain'), '');
  assert.equal(github.board.get(Y), 'In test');
});

test('with flow.next on the conflict round of a take says who recorded it, so next begins the task after its third round and asks the owner once it was begun; with it off the event is as before', async () => {
  const X = 7441;
  const rounds = () => ['review', 'fixer'].map((kind) => ({ ts: at('08'), event: 'round', issue: X, kind }));
  const previous = useConfig(config());
  try {
    for (const [next, extra] of [[false, {}], [true, { by: 'test-take' }]]) {
      useConfig({ ...previous, flow: { ...previous.flow, next } });
      await arrange([X], { board: { [X]: 'Ready for test' }, testOn: { [X]: 'Desktop' }, events: () => [...rounds(), queued(X, '09', ['desktop'])], bodies: { [X]: { state: 'OPEN', labels: [], body: `Role: flutter\nSlug: pause\n\n## Files / modules\n\n- \`${fileOf(X)}\`\n` } } });
      advanceMain(repos, fileOf(X), 'main line\n');
      await take('desktop');
      const { ts, ...recorded } = ofEvent('round').at(-1);
      assert.deepEqual(recorded, { issue: X, kind: 'conflict', ...extra, event: 'round' });
      if (next) {
        assert.equal((await steps.next(context)).reopened[0].action.name, 'begin');
        writeEvents(repos, { ts: new Date().toISOString(), event: 'begin', issue: X });
        assert.equal((await steps.next(context)).reopened[0].action.name, 'ask');
      }
      await service.close();
    }
  } finally {
    useConfig(previous);
  }
});

test('two testers started together on one Both card both take it: the second joins, Agent is qa-both and each verdict is taken', async () => {
  await arrange([7438], { board: { 7438: 'Ready for test' }, testOn: { 7438: 'Both' }, events: () => [queued(7438, '10', BOTH)] });

  const [desktop, mobile] = await Promise.all([take('desktop'), take('mobile')]);

  assert.deepEqual([desktop.issue, mobile.issue], [7438, 7438]);
  assert.equal(mobile.head, desktop.head);
  assert.equal(github.board.get(7438), 'In test');
  assert.equal(github.agents.get(7438), 'qa-both');
  assert.deepEqual(ofEvent('test_take').map(({ group, head }) => ({ group, head })), [{ group: 'desktop', head: desktop.head }, { group: 'mobile', head: desktop.head }]);
  assert.equal((await done('desktop', 7438, 'pass')).ok, true);
  assert.equal(github.agents.get(7438), 'qa-mobile');
});

test('a next that runs while the card is moving to In test leaves it under its tester', async () => {
  await arrange([7439], { board: { 7439: 'Ready for test' }, testOn: { 7439: 'Both' }, events: () => [queued(7439, '10', BOTH)] });
  const { setRowStatus } = context.service;
  let gap;
  context.service = {
    ...context.service,
    setRowStatus: async (issue, status) => {
      if (status === 'test' && !gap) {
        gap = steps.next(context);
        await gap;
      }
      return setRowStatus(issue, status);
    },
  };

  const taken = await take('desktop');

  assert.equal(taken.issue, 7439);
  assert.equal((await gap).requeued, undefined);
  assert.equal(github.board.get(7439), 'In test');
  assert.equal(github.agents.get(7439), 'qa-desktop');
});

test('a take lock left by a tester process that is gone is taken over, and the take leaves no lock behind', async () => {
  await arrange([7440], { board: { 7440: 'Ready for test' }, testOn: { 7440: 'Desktop' }, events: () => [queued(7440, '10', ['desktop'])] });
  const lock = join(context.stateDir, 'test-take.lock');
  mkdirSync(context.stateDir, { recursive: true });
  writeFileSync(lock, JSON.stringify({ pid: spawnSync(process.execPath, ['-e', '']).pid, at: new Date().toISOString() }));

  assert.equal((await take('desktop')).issue, 7440);
  assert.equal(existsSync(lock), false);
});
