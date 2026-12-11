import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { connect } from '../../service/api.mjs';
import { replacePause, replaceRunner, run } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, ISSUE, gitIn, taskRepos } from './support.mjs';

const LOOKUP = `gh api --method GET repos/{owner}/{repo}/pulls -F head=example-owner:${BRANCH} -F state=open -F per_page=1`;
const DENIED = 'gh: Resource not accessible by personal access token (HTTP 403)';
const BURST = 'gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)';
const FOUND = { ok: true, pr: 7206, url: 'https://github.com/owner/repo/pull/7206', rebased: false, pushed: true, created: false };

let service;
let previousConfig;
let pauses;

beforeEach(async () => {
  previousConfig = useConfig({ ...config(), repository: 'example-owner/repo' });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }] });
  pauses = [];
  replacePause((ms) => pauses.push(ms));
});

afterEach(() => {
  service.close();
  replacePause(null);
  useConfig(previousConfig);
});

/** The push fixture: real repositories in the temp folder and the fake gh with `pulls` open and `restFailures` planted. */
function fixture({ pulls = {}, restFailures = {} } = {}) {
  const github = fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress }, pulls, restFailures });
  const repos = taskRepos();
  const context = { ...mainFolder(), root: repos.root, service: connect({ url: service.url, token: service.token }) };
  return { github, repos, context, withText: [String(ISSUE), '--title', 'Push demo', '--body-file', repos.bodyFile] };
}

const posts = (github) => github.commands.filter((line) => line.startsWith('gh api --method POST repos/{owner}/{repo}/pulls'));
const sent = (github, line) => github.commands.filter((command) => command === line).length;
const prCommands = (github) => github.commands.filter((line) => line.startsWith('gh pr '));
const originRef = (repos) => gitIn(repos.origin, 'for-each-ref', `refs/heads/${BRANCH}`);

test('TC-rest-open-pull-lookup-01 push takes the open pull request the REST list answers and posts none', async () => {
  const { github, context } = fixture({ pulls: { 7206: { branch: BRANCH } } });

  const result = await steps.push(context, [String(ISSUE)]);

  assert.deepEqual(result, FOUND);
  assert.equal(sent(github, LOOKUP), 1);
  assert.deepEqual(posts(github), []);
  assert.deepEqual(prCommands(github), []);
});

test('TC-rest-open-pull-lookup-01 push opens pull request 101 when the REST list answers none', async () => {
  const { github, context, withText } = fixture();

  const result = await steps.push(context, withText);

  assert.deepEqual(result, { ok: true, pr: 101, url: pullUrl(101), rebased: false, pushed: true, created: true });
  assert.equal(sent(github, LOOKUP), 1);
  assert.equal(posts(github).length, 1);
  assert.deepEqual(prCommands(github), []);
});

test('TC-rest-open-pull-lookup-02 push opens a new pull request and never takes the open one of another branch', async () => {
  const { github, context, withText } = fixture({ pulls: { 7300: { branch: 'ops/other' } } });
  const unqualified = run('gh', ['api', '--method', 'GET', 'repos/{owner}/{repo}/pulls', '-F', `head=${BRANCH}`, '-F', 'state=open']);
  assert.deepEqual(JSON.parse(unqualified.stdout).map((pull) => pull.number), [7300]);

  const result = await steps.push(context, withText);

  assert.deepEqual(result, { ok: true, pr: 7301, url: pullUrl(7301), rebased: false, pushed: true, created: true });
  assert.deepEqual(github.pulls[7301], { branch: BRANCH, base: 'main', title: 'Push demo', body: '## What changed\n\nThe demo.\n' });
  assert.equal(sent(github, LOOKUP), 1);
});

const refusals = [
  ['a 403', [DENIED], 1, [], DENIED],
  ['a burst on all three tries', [BURST, BURST, BURST], 3, [60000, 120000], 'tried 3 times'],
];

for (const [name, failures, tries, waits, quoted] of refusals) {
  test(`TC-rest-open-pull-lookup-03 push fails before pushing or opening anything when the lookup is refused with ${name}`, async () => {
    const { github, repos, context } = fixture({ pulls: { 7206: { branch: BRANCH } }, restFailures: { [LOOKUP]: [...failures] } });

    await assert.rejects(steps.push(context, [String(ISSUE)]), (error) => error.message.includes(failures[0].slice(4)) && error.message.includes(quoted));

    assert.equal(sent(github, LOOKUP), tries);
    assert.deepEqual(pauses, waits);
    assert.equal(originRef(repos), '');
    assert.deepEqual(posts(github), []);
    assert.equal(github.board.get(ISSUE), STATUS.progress);
  });
}

test('TC-rest-open-pull-lookup-03 push sends the lookup again after one burst and answers the open pull request', async () => {
  const { github, context } = fixture({ pulls: { 7206: { branch: BRANCH } }, restFailures: { [LOOKUP]: [BURST] } });

  const result = await steps.push(context, [String(ISSUE)]);

  assert.deepEqual(result, FOUND);
  assert.equal(sent(github, LOOKUP), 2);
  assert.deepEqual(pauses, [60000]);
  assert.deepEqual(posts(github), []);
});

test('push fails before pushing or opening anything when the lookup answers no list', async () => {
  const { github, repos, context, withText } = fixture();
  const fake = replaceRunner(null);
  replaceRunner((command, args, options) => ([command, ...args].join(' ') === LOOKUP ? { ok: true, status: 0, timedOut: false, stdout: '{"message":"Moved"}', stderr: '' } : fake(command, args, options)));

  await assert.rejects(steps.push(context, withText), /answered no list of pull requests for ops\/demo/);

  assert.equal(originRef(repos), '');
  assert.deepEqual(posts(github), []);
});
