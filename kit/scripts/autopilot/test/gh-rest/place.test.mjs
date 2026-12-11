import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { replacePause, replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { setup } from '../steps/unplaced/support.mjs';

const READ_48 = 'gh api repos/{owner}/{repo}/issues/48';
const READ_91 = 'gh api repos/{owner}/{repo}/issues/91';
const ISSUE_48 = { number: 48, state: 'open', title: 'Pause an upload', html_url: 'https://github.com/owner/repo/issues/48', body: null, labels: [{ name: 'reopened' }] };
const ANSWERS = { [READ_48]: ISSUE_48, [READ_91]: { ...ISSUE_48, number: 91, html_url: 'https://github.com/owner/repo/issues/91', state: 'closed' } };
const PLACED = { ok: true, issue: 48, position: 1, status: 'todo', cardMoved: false, already: false };
const BURSTS = ['gh: API rate limit exceeded for user ID 1. (HTTP 403)', 'gh: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (HTTP 403)'];

let service;
let pauses;

afterEach(() => {
  service?.close();
  replacePause(null);
});

/** The place fixture whose REST reads of issues 48 and 91 answer the case's JSON once the fake lets them through. */
async function fixture(restFailures = {}) {
  const made = await setup({ rows: [20], board: { 20: 'Todo', 48: 'Todo', 91: 'Todo' }, issues: { 48: { state: 'OPEN', labels: ['reopened'] }, 91: { state: 'CLOSED', labels: [] } }, restFailures });
  service = made.service;
  const fake = replaceRunner(null);
  replaceRunner((command, args, options) => {
    const answer = fake(command, args, options);
    const literal = ANSWERS[[command, ...args].join(' ')];
    return answer.ok && literal ? { ...answer, stdout: JSON.stringify(literal) } : answer;
  });
  pauses = [];
  replacePause((ms) => pauses.push(ms));
  return made;
}

const sent = (github, line) => github.commands.filter((command) => command === line).length;

test('TC-rest-issue-calls-01 place reads the issue through REST, takes its title, and refuses a closed one', async () => {
  const { context, github } = await fixture();

  const first = await steps.place(context, ['48', '1', 'unblocks the others']);
  const second = await steps.place(context, ['91', '2', 'x']);

  assert.deepEqual(first, PLACED);
  assert.equal(service.state.rows.find((row) => row.issue === 48).title, 'Pause an upload');
  assert.deepEqual(second, { ok: false, reason: 'Issue 91 is closed, so it gets no row.' });
  assert.deepEqual(github.commands.filter((line) => line.startsWith('gh issue ')), []);
});

for (const text of BURSTS) {
  test(`TC-rest-issue-calls-04 a REST read refused once for a burst is sent again after 60 s (${text.slice(4, 40)})`, async () => {
    const { context, github } = await fixture({ [READ_48]: [text] });

    const result = await steps.place(context, ['48', '1', 'x']);

    assert.deepEqual(result, PLACED);
    assert.equal(sent(github, READ_48), 2);
    assert.deepEqual(pauses, [60000]);
  });

  test(`TC-rest-issue-calls-04 a REST read refused on all three tries answers ok false with the tries (${text.slice(4, 40)})`, async () => {
    const { context, github } = await fixture({ [READ_48]: [text, text, text] });

    const result = await steps.place(context, ['48', '1', 'x']);

    assert.equal(result.ok, false);
    assert.match(result.reason, /tried 3 times/);
    assert.equal(sent(github, READ_48), 3);
    assert.deepEqual(pauses, [60000, 120000]);
  });
}
