import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const LEFTOVER = 'needs-owner';
const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };

let service;
let github;
let context;

afterEach(() => service.close());

async function arrange({ labels, board = 'In test', status = 'test', pulls = {} }) {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels, title: 'Pause an upload' } }, board: { [ISSUE]: board }, pulls: { [PR]: { branch: BRANCH }, ...pulls } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
}

test('TC-drop-needs-owner-label-01 ask and ready leave the labels alone, except that ready drops reopened', async () => {
  await arrange({ labels: ['reopened'] });

  const asked = await steps.ask(context, [String(ISSUE), 'Which name?', 'First (recommended)']);

  assert.deepEqual(asked, { ok: true });
  assert.deepEqual(github.issues[ISSUE].labels, ['reopened']);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');

  const ready = await steps.ready(context, [String(ISSUE), String(PR), 'Adds pause.']);

  assert.deepEqual(ready, { ok: true });
  assert.deepEqual(github.issues[ISSUE].labels, []);
  assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  assert.equal(service.state.rows[0].status, 'owner');
});

const PARTIAL = 7206;
const SECOND = 7013;
const CARRIED_OUT = [
  { kind: 'answer', event: { issue: ISSUE, data: { option: 1, text: 'Use the second name.' } }, labels: [LEFTOVER] },
  { kind: 'send_back', event: { issue: ISSUE, pr: PR, data: { text: 'Rename the button.' } }, labels: [LEFTOVER, 'reopened'] },
  { kind: 'merge', event: { issue: ISSUE, pr: PARTIAL, data: MERGED }, labels: [LEFTOVER] },
];
for (const { kind, event, labels } of CARRIED_OUT) {
  test(`TC-drop-needs-owner-label-02 the ${kind} event keeps a leftover label, adds none to another issue and moves the card to Todo`, async () => {
    await arrange({ labels: [LEFTOVER], board: 'Waiting for owner', status: 'owner', pulls: { [PARTIAL]: { branch: BRANCH, closes: [] } } });
    github.issues[SECOND] = { state: 'OPEN', labels: [] };
    service.addEvent(kind, event);

    await steps.next(context);

    assert.deepEqual(github.issues[ISSUE].labels.toSorted(), labels.toSorted());
    assert.deepEqual(github.issues[SECOND].labels, []);
    assert.equal(github.board.get(ISSUE), 'Todo');
    assert.equal(service.state.rows[0].status, 'todo');
  });
}
