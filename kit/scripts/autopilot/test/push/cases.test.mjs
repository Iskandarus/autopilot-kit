import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { casesRefusal } from '../../parallel/cases.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, pullUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { BRANCH, ISSUE, commitIn, gitIn, originHead, taskRepos } from './support.mjs';

const PR = 7206;
const ISSUE_READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;
const DENIED = 'gh: Resource not accessible by personal access token (HTTP 403)';
const PUSHED = { ok: true, pr: PR, url: pullUrl(PR), rebased: false, pushed: true, created: false };
const RUST_TEST = '#[test]\nfn tc_demo_01_x() {}\n';

const listed = (...rows) => `## Test cases\n\n| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n${rows.map(([id, level]) => `| ${id} | happy | ${level} | Given a, when b, then c | AC1 |\n`).join('')}`;

let service;
let previousConfig;

beforeEach(async () => {
  previousConfig = useConfig({ ...config(), repository: 'example-owner/repo', testCases: { ...config().testCases, folders: ['**/*.rs'] } });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Push demo', status: 'progress' }] });
});

afterEach(() => {
  service.close();
  useConfig(previousConfig);
});

/** A begun task with an open pull request, whose head holds a Rust test of TC-demo-01 and whose issue has `body`. */
function begunTask(body, restFailures = {}) {
  const github = fakeGitHub({ realGit: true, board: { [ISSUE]: STATUS.progress }, pulls: { [PR]: { branch: BRANCH } }, issues: { [ISSUE]: { state: 'OPEN', labels: [], body } }, restFailures });
  const repos = taskRepos();
  commitIn(repos.worktree, 'demo.rs', RUST_TEST, 'Test the demo');
  return { github, repos, push: () => steps.push({ ...mainFolder(), root: repos.root, service: service.client() }, [String(ISSUE)]) };
}

function assertInReview({ github, repos }) {
  assert.equal(originHead(repos, BRANCH), gitIn(repos.worktree, 'rev-parse', 'HEAD'));
  assert.equal(github.board.get(ISSUE), STATUS.review);
  assert.equal(service.state.rows[0].status, 'review');
}

test('TC-rust-case-names-03 push names the unit case that has no test, which ready refuses, and moves the card to In review', async () => {
  const body = listed(['TC-demo-01', 'unit'], ['TC-demo-02', 'unit']);
  const task = begunTask(body);

  const result = await task.push();

  assert.deepEqual(result, { ...PUSHED, missingCases: ['TC-demo-02'] });
  assertInReview(task);
  assert.match(casesRefusal(task.repos.worktree, body, ISSUE), /cases: TC-demo-02\. /);
});

test('push reads the issue once for its cases and its card', async () => {
  const task = begunTask(listed(['TC-demo-01', 'unit']));

  await task.push();

  assert.equal(task.github.commands.filter((line) => line === ISSUE_READ).length, 1);
});

const complete = [
  ['every unit case has its test', listed(['TC-demo-01', 'unit'])],
  ['the section says None (docs)', '## Test cases\n\nNone (docs)\n'],
  ['only device cases are listed', listed(['TC-demo-03', 'device'], ['TC-demo-04', 'device-windows'])],
];

for (const [name, body] of complete) {
  test(`TC-rust-case-names-04 push answers no missingCases when ${name}`, async () => {
    const task = begunTask(body);

    assert.deepEqual(await task.push(), PUSHED);
    assertInReview(task);
  });
}

test('TC-rust-case-names-05 push answers casesUnread and still moves the card when the issue cannot be read', async () => {
  const task = begunTask(listed(['TC-demo-02', 'unit']), { [ISSUE_READ]: Array(9).fill(DENIED) });

  const { casesUnread, ...result } = await task.push();

  assert.deepEqual(result, PUSHED);
  assert.ok(casesUnread.includes(DENIED), casesUnread);
  assertInReview(task);
});
