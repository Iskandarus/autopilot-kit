import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { replacePause, run } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { answering, arrange, refusing } from '../gh-burst/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const TOO_QUICKLY = 'was submitted too quickly';
const LABEL_ADD = `api --method POST repos/{owner}/{repo}/issues/${ISSUE}/labels --input -`;
const LABEL_REMOVE = `api --method DELETE repos/{owner}/{repo}/issues/${ISSUE}/labels/reopened`;
const COMMENT_POST = `api --method POST repos/{owner}/{repo}/issues/${ISSUE}/comments --input -`;
const RETRIED = [LABEL_ADD, LABEL_REMOVE];
const TRIED_ONCE = [COMMENT_POST, `api --method PATCH repos/{owner}/{repo}/issues/${ISSUE} --input -`, 'api --method POST repos/{owner}/{repo}/labels --input -'];

let restore = () => {};
let service = null;

afterEach(async () => {
  restore();
  restore = () => {};
  replacePause(null);
  await service?.close();
  service = null;
});

const inputOf = (line) => (line.endsWith('--input -') ? '{"labels":["reopened"]}' : undefined);

for (const line of RETRIED) {
  test(`TC-rest-issue-calls-05 the label write "${line}" refused for a burst is sent again after 60 s`, () => {
    const fixture = arrange([refusing(TOO_QUICKLY), answering('[]')]);
    restore = fixture.restore;

    const result = run('gh', line.split(' '), { input: inputOf(line) });

    assert.equal(result.ok, true);
    assert.equal(fixture.calls.length, 2);
    assert.deepEqual(fixture.pauses, [60000]);
  });
}

for (const line of TRIED_ONCE) {
  test(`TC-rest-issue-calls-05 the write "${line}" refused for a burst is sent once`, () => {
    const fixture = arrange([refusing(TOO_QUICKLY), answering('{}')]);
    restore = fixture.restore;

    const result = run('gh', line.split(' '), { input: '{"body":"x"}' });

    assert.equal(result.ok, false);
    assert.equal(fixture.calls.length, 1);
    assert.deepEqual(fixture.pauses, []);
  });
}

async function eventWorld(restFailures) {
  const journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'owner' }] });
  const github = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' }, restFailures });
  const pauses = [];
  replacePause((ms) => pauses.push(ms));
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { journal, github, pauses, context };
}

test('TC-rest-issue-calls-05 a send back whose label add is refused once labels the issue once and is acknowledged', async () => {
  const { journal, pauses, context } = await eventWorld({ [`gh ${LABEL_ADD}`]: [TOO_QUICKLY] });
  service.addEvent('send_back', { issue: ISSUE, pr: 7205, data: { text: 'Rename the button.' } });

  const result = await steps.next(context);

  assert.deepEqual(result.failed, []);
  assert.deepEqual(journal.filter((line) => line === `label ${ISSUE} +reopened`), [`label ${ISSUE} +reopened`]);
  assert.deepEqual(pauses, [60000]);
  assert.equal(service.state.events[0].acked, true);
});

test('TC-rest-issue-calls-05 an answer whose comment POST is refused sends it once and leaves the event for the next read', async () => {
  const { github, pauses, context } = await eventWorld({ [`gh ${COMMENT_POST}`]: [TOO_QUICKLY] });
  service.addEvent('answer', { issue: ISSUE, data: { option: null, text: 'Yes.' } });

  const result = await steps.next(context);

  assert.equal(github.commands.filter((line) => line === `gh ${COMMENT_POST}`).length, 1);
  assert.equal(service.state.events[0].acked, false);
  assert.deepEqual(result.failed.map((failure) => failure.kind), ['answer']);
  assert.match(result.failed[0].reason, /was submitted too quickly/);
  assert.deepEqual(pauses, []);
});

const PAGE_READ = `api --method GET repos/{owner}/{repo}/issues/${ISSUE}/comments -F per_page=100 -F page=2`;
const FIELD_POST = `api repos/{owner}/{repo}/issues/${ISSUE}/comments -F per_page=100`;

test('a GET whose fields are its query is retried on a burst, and fields with no method named are a POST tried once', () => {
  const read = arrange([refusing(TOO_QUICKLY), answering('[]')]);
  restore = read.restore;
  assert.equal(run('gh', PAGE_READ.split(' ')).ok, true);
  assert.equal(read.calls.length, 2);
  assert.deepEqual(read.pauses, [60000]);
  restore();

  const post = arrange([refusing(TOO_QUICKLY), answering('{}')]);
  restore = post.restore;
  assert.equal(run('gh', FIELD_POST.split(' ')).ok, false);
  assert.equal(post.calls.length, 1);
  assert.deepEqual(post.pauses, []);
});
