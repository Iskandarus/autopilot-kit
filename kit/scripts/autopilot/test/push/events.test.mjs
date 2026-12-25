import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { readEvents } from '../../analyze/read/journal.mjs';
import { config, useConfig } from '../../config/active.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { eventsPathOf, markFinished, startJournal } from '../../run/journal.mjs';
import { steps } from '../../skill.mjs';
import { failure, replaceFs } from '../service/state/support.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { advanceMain, gitIn, originHead, taskRepos } from './support.mjs';

const ISSUE = 7301;
const PR = 7205;
const BRANCH = 'core/x';
const FILE = 'app/x.mjs';
const PULL_READ = `gh api repos/{owner}/{repo}/pulls/${PR}`;

let service;
let github;
let repos;
let context;
let journal;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Change x', status: 'progress' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress }, pulls: { [PR - 1]: { branch: 'core/other', state: 'CLOSED' } } });
  repos = taskRepos({ issue: ISSUE, branch: BRANCH, file: FILE });
  context = { ...mainFolder(), root: repos.root, service: service.client() };
  journal = startJournal(repos.root);
});

afterEach(() => service.close());

const push = (...more) => steps.push(context, [String(ISSUE), ...more]);
const firstPush = () => push('--title', 'Change x', '--body-file', repos.bodyFile);
const headNow = () => gitIn(repos.worktree, 'rev-parse', 'HEAD');
const logged = () => readEvents(eventsPathOf(journal)).events.filter(({ event }) => event.startsWith('push')).map(({ ts, ...event }) => event);

test('TC-next-action-flight-05 push logs the pull request with its head and later a conflict with its files, and answers as before', async () => {
  const first = await firstPush();

  const head = headNow();
  assert.deepEqual(first, { ok: true, pr: PR, url: pullUrl(PR), rebased: false, pushed: true, created: true });
  assert.deepEqual(logged(), [{ event: 'push', issue: ISSUE, pr: PR, head, branch: BRANCH }]);
  assert.equal(originHead(repos, BRANCH), head);

  advanceMain(repos, FILE, 'line of main\n');
  const second = await push();
  assert.deepEqual(second, { ok: false, conflict: true, files: [FILE], reason: `The rebase on origin/main conflicts in ${FILE}. It was aborted and nothing was pushed: run a conflict round.` });
  assert.deepEqual(logged().slice(1), [{ event: 'push_conflict', issue: ISSUE, files: [FILE] }]);
});

test('a push that finds its commit there already logs the pull request again', async () => {
  await firstPush();
  const again = await push();
  assert.deepEqual(again, { ok: true, pr: PR, url: pullUrl(PR), rebased: false, pushed: false, created: false });
  assert.deepEqual(logged().map(({ pr, head }) => [pr, head]), [[PR, headNow()], [PR, headNow()]]);
});

test('a push goes through with its answer when the event log cannot be written, and warns', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
    return original(path, ...rest);
  });
  assert.deepEqual(await firstPush(), { ok: true, pr: PR, url: pullUrl(PR), rebased: false, pushed: true, created: true });
  assert.equal(originHead(repos, BRANCH), headNow());
  assert.equal(github.board.get(ISSUE), STATUS.review);
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments[0]), [`The push event of issue ${ISSUE} was not written: EBUSY: the file is held by another process. The push goes on all the same.`]);
});

test('a conflict is answered as before when the event log cannot be written', async (t) => {
  t.mock.method(console, 'warn', () => {});
  advanceMain(repos, FILE, 'line of main\n');
  replaceFs(t, 'appendFileSync', () => () => {
    throw failure('EBUSY');
  });
  const result = await firstPush();
  assert.deepEqual([result.ok, result.conflict, result.files], [false, true, [FILE]]);
});

test('a push with no run open logs nothing and answers as before', async () => {
  markFinished(journal);
  assert.deepEqual(await firstPush(), { ok: true, pr: PR, url: pullUrl(PR), rebased: false, pushed: true, created: true });
  assert.deepEqual(logged(), []);
});

const actionNow = async () => (await steps.next(context)).inFlight[0].action;

test('TC-next-action-flight-05 next reads the pull request a push logged by its number, with no search by branch, and the conflict of a later push with its files', async (t) => {
  const previous = useConfig({ ...config(), flow: { review: true, launch: true, next: true } });
  t.after(() => useConfig(previous));
  await firstPush();
  github.pulls[PR].head = headNow();
  github.restCalls.length = 0;
  const pushedRow = await actionNow();
  assert.deepEqual([pushedRow.name, pushedRow.by], ['review', 'reviewer']);
  const lines = github.restCalls.map(({ line }) => line);
  assert.ok(lines.includes(PULL_READ), lines.join('\n'));
  assert.deepEqual(lines.filter((line) => /\/pulls(?: |$)/.test(line)), []);

  advanceMain(repos, FILE, 'line of main\n');
  assert.equal((await push()).conflict, true);
  const conflictRow = await actionNow();
  assert.deepEqual([conflictRow.name, conflictRow.by], ['lead', 'lead']);
  assert.match(conflictRow.reason, /conflicts with origin\/main in app\/x\.mjs/);
});
