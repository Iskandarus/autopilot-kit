import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { markPosted, wasPosted } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { openJournal } from './support.mjs';

const ISSUE = 7012;
const OTHER = 7013;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const ASK = [String(ISSUE), 'Which name?', 'First (recommended)'];
const OTHER_KEY = `question ${OTHER} abc`;

let service;
let github;
let context;

afterEach(() => service.close());

async function arrangeRefusedAsk() {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'review' }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: 'In review' }, pulls: { [PR]: { branch: BRANCH } } });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
  openJournal(github);
  github.writesRefused = true;
  const refused = await steps.ask(context, ASK);
  assert.equal(refused.retry, true);
  markPosted(context.stateDir, OTHER_KEY);
  github.writesRefused = false;
}

for (const [kind, data] of [['answer', { option: 1, text: 'First.' }], ['send_back', { text: 'Rename it.' }], ['merge', { ok: true, sha: 'abc' }]]) {
  test(`TC-drop-needs-owner-label-07 after a refused move and ${kind} in the bot, the same question is posted again`, async () => {
    await arrangeRefusedAsk();
    assert.equal(service.state.questions.length, 1);

    service.addEvent(kind, { issue: ISSUE, pr: PR, data });
    await steps.next(context);
    const again = await steps.ask(context, ASK);

    assert.deepEqual(again, { ok: true });
    assert.equal(service.state.questions.length, 2);
    assert.equal(github.board.get(ISSUE), 'Waiting for owner');
    assert.equal(wasPosted(context.stateDir, OTHER_KEY), true);
  });
}
