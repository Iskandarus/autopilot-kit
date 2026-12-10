import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, test } from 'node:test';
import { questionMark } from '../../parallel/issues.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub, issueUrl } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const ISSUE = 7012;
const QUESTION = 'Ship the pause?';
const MARKER = `<!-- autopilot ${questionMark(QUESTION)} -->`;
const pageRead = (page) => `gh api --method GET repos/{owner}/{repo}/issues/${ISSUE}/comments -F per_page=100 -F page=${page}`;
const POST = `gh api --method POST repos/{owner}/{repo}/issues/${ISSUE}/comments --input -`;

let service;

afterEach(() => service?.close());

async function arrange(count) {
  const journal = [];
  service = await fakeService({ journal, rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'progress' }] });
  const github = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: 'In progress' } });
  for (let id = 1; id <= count; id += 1) {
    const body = id === 120 ? `note ${id}\n\n${MARKER}` : `note ${id}`;
    github.comments.push({ issue: ISSUE, id, node_id: `IC_kwtest${id}`, body, text: body });
  }
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  return { journal, github, context };
}

test('TC-rest-issue-calls-02 ask finds its question past the first REST page of 100 comments and posts no second one', async () => {
  const { journal, github, context } = await arrange(130);

  const result = await steps.ask(context, [String(ISSUE), QUESTION]);

  assert.equal(result.ok, true);
  assert.equal(journal.includes(`comment ${ISSUE}`), false);
  assert.equal(github.comments.length, 130);
  assert.deepEqual(github.commands.filter((line) => line.includes(`/issues/${ISSUE}/comments`)), [pageRead(1), pageRead(2)]);
  assert.deepEqual(service.state.questions.map(({ title, url }) => ({ title, url })), [{ title: 'Pause an upload', url: issueUrl(ISSUE) }]);
  assert.equal(github.commands.some((line) => line.startsWith('gh issue ')), false);
});

test('TC-rest-issue-calls-02 ask on an issue with no comments sends one REST comment POST with its JSON on stdin and writes no file', async () => {
  const { journal, github, context } = await arrange(0);
  const before = readdirSync(tmpdir());

  const result = await steps.ask(context, [String(ISSUE), QUESTION]);

  assert.equal(result.ok, true);
  const posts = github.restCalls.filter(({ line }) => line === POST);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].input, JSON.stringify({ body: `${QUESTION}\n\n${MARKER}` }));
  assert.deepEqual(readdirSync(tmpdir()), before);
  assert.deepEqual(journal.filter((line) => line === `comment ${ISSUE}`), [`comment ${ISSUE}`]);
  assert.equal(github.commands.some((line) => line.startsWith('gh issue ')), false);
});
