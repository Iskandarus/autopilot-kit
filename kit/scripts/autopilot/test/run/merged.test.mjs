process.env.TZ = 'UTC';
import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const MERGED = { ok: true, sha: 'abc1234', refusal: null, reason: null, trailer: false };

let service;
let context;
let events;

const logged = () => readFileSync(events, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ event }) => event === 'merged');

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  fakeGitHub({
    issues: { [ISSUE]: { state: 'OPEN', labels: [] } },
    board: { [ISSUE]: 'Waiting for owner' },
    pulls: { [PR]: { branch: BRANCH, closes: [ISSUE] } },
  });
  context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  worktreeFolder(context.root, BRANCH);
  events = (await steps.start(context)).events;
});

afterEach(() => service.close());

test('TC-run-journal-02 a merge carried out by next writes a merged line with the issue and the pull request', async () => {
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: MERGED });

  await steps.next(context);

  assert.deepEqual(logged().map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: PR }]);
});

test('TC-run-journal-02 a refused merge writes no merged line', async () => {
  service.addEvent('merge', { issue: ISSUE, pr: PR, data: { ok: false, sha: null, refusal: 'conflict', reason: 'It conflicts with main.', trailer: null } });

  await steps.next(context);

  assert.deepEqual(logged(), []);
});
