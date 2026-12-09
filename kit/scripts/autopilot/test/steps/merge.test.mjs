import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const PARTIAL = 7206;
const BRANCH = 'flutter/pause-upload';
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };
const STAYS_OPEN = `PR #${PARTIAL} is merged, and the issue stays open for the rest of its work.`;

let journal;
let service;
let github;
let context;

const posted = () => github.comments.map((comment) => [comment.issue, comment.text]);

function before(first, second) {
  const [a, b] = [journal.indexOf(first), journal.indexOf(second)];
  assert.ok(a !== -1 && b !== -1 && a < b, `"${first}" comes before "${second}" in ${JSON.stringify(journal)}`);
}

beforeEach(async () => {
  journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  github = fakeGitHub({
    journal,
    issues: { [ISSUE]: { state: 'OPEN', labels: [] } },
    board: { [ISSUE]: 'Waiting for owner' },
    pulls: { [PR]: { branch: BRANCH, closes: [ISSUE] }, [PARTIAL]: { branch: BRANCH, closes: [] } },
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
});

afterEach(() => service.close());

test('a merge pulls main, closes the worktree, moves the card to Done and removes the row, then acknowledges', async () => {
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });

  const result = await steps.next(context);

  assert.deepEqual(result.merged, [{ pr: PR, issue: ISSUE, sha: 'abc1234', pulled: true, ledger: { ok: true, marked: 0 } }]);
  before('git pull', 'worktree removed flutter-pause-upload');
  before('worktree removed flutter-pause-upload', `board ${ISSUE} Done`);
  before(`board ${ISSUE} Done`, `row ${ISSUE} removed`);
  before(`row ${ISSUE} removed`, 'ack 1');
  assert.deepEqual(service.state.rows, []);
});

test('a merge by text, without a card, tidies the issue its pull request closes', async () => {
  service.addEvent('merge', { issue: null, pr: PR, data: MERGED });

  const result = await steps.next(context);

  assert.equal(result.merged[0].issue, ISSUE);
  assert.equal(github.board.get(ISSUE), 'Done');
});

test('a pull request merged before the press is tidied as a merge', async () => {
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: { ok: false, sha: null, refusal: 'merged', reason: 'Already merged.' } });

  const result = await steps.next(context);

  assert.equal(result.merged[0].mergedBefore, true);
  assert.equal(github.board.get(ISSUE), 'Done');
});

test('a refused merge is reported and leaves the card and the worktree as they are', async () => {
  const data = { ok: false, sha: null, refusal: 'conflict', reason: 'It conflicts with main.', trailer: null };
  service.addEvent('merge', { issue: ISSUE, pr: PR, data });

  const result = await steps.next(context);

  assert.deepEqual(result.notMerged, [{ pr: PR, issue: ISSUE, refusal: 'conflict', reason: 'It conflicts with main.' }]);
  assert.deepEqual(result.merged, []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');
  assert.ok(!journal.includes('git pull'));
  assert.ok(service.state.events[0].acked);
});

test('a merge leaves a main folder with uncommitted changes as it is, and still tidies the task', async () => {
  github.dirty = true;
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });

  const result = await steps.next(context);

  assert.equal(result.merged[0].pulled, false);
  assert.ok(!journal.includes('git pull'));
  assert.ok(journal.includes('worktree removed flutter-pause-upload'));
  assert.equal(github.board.get(ISSUE), 'Done');
});

test('a merge that leaves its issue open tidies the worktree, keeps the row and puts the card back in Todo with a comment', async () => {
  service.addEvent('merge', { issue: ISSUE, pr: PARTIAL, data: MERGED });

  const result = await steps.next(context);

  assert.deepEqual(result.merged, [{ pr: PARTIAL, issue: ISSUE, sha: 'abc1234', pulled: true, stillOpen: true, status: 'todo' }]);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.deepEqual(service.state.rows.map((row) => [row.issue, row.status]), [[ISSUE, 'todo']]);
  assert.deepEqual(github.issues[ISSUE].labels, []);
  assert.deepEqual(posted(), [[ISSUE, STAYS_OPEN]]);
  assert.match(github.comments[0].body, /<!-- autopilot event 1 -->$/);
  assert.deepEqual(result.todo.map((row) => row.issue), [ISSUE]);
  assert.ok(!journal.includes(`board ${ISSUE} Done`));
  before('worktree removed flutter-pause-upload', `branch deleted ${BRANCH}`);
  before(`branch deleted ${BRANCH}`, `board ${ISSUE} Todo`);
  before(`row ${ISSUE} todo`, `comment ${ISSUE}`);
  before(`comment ${ISSUE}`, 'ack 1');
});

test('a merge that leaves its issue open, carried out again after a failed acknowledgement, comments once', async () => {
  service.state.failingAcks = 1;
  service.addEvent('merge', { issue: ISSUE, pr: PARTIAL, data: MERGED });

  const first = await steps.next(context);
  const second = await steps.next(context);

  assert.equal(first.failed.length, 1);
  assert.deepEqual(second.failed, []);
  assert.ok(service.state.events[0].acked);
  assert.deepEqual(posted(), [[ISSUE, STAYS_OPEN]]);
  assert.equal(github.board.get(ISSUE), 'Todo');
  assert.equal(service.state.rows[0].status, 'todo');
});

test('a merge that leaves its issue open puts a card handed over from Blocked back in Blocked, on a retry too', async () => {
  await steps.status(context, [String(ISSUE), 'blocked']);
  await steps.ask(context, [String(ISSUE), 'Merge the part that is done?', 'Yes (recommended)']);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  service.state.failingAcks = 1;
  service.addEvent('merge', { issue: ISSUE, pr: PARTIAL, data: MERGED });

  await steps.next(context);
  const result = await steps.next(context);

  assert.equal(github.board.get(ISSUE), 'Blocked');
  assert.equal(service.state.rows[0].status, 'blocked');
  assert.deepEqual(result.blocked.map((row) => row.issue), [ISSUE]);
  assert.ok(service.state.events[0].acked);
});

test('a merge whose pull request does not close the issue still finishes it when the issue is closed', async () => {
  github.issues[ISSUE].state = 'CLOSED';
  service.addEvent('merge', { issue: ISSUE, pr: PARTIAL, data: MERGED });

  const result = await steps.next(context);

  assert.deepEqual(result.merged, [{ pr: PARTIAL, issue: ISSUE, sha: 'abc1234', pulled: true, ledger: { ok: true, marked: 0 } }]);
  assert.equal(github.board.get(ISSUE), 'Done');
  assert.deepEqual(service.state.rows, []);
  assert.deepEqual(github.comments, []);
});
