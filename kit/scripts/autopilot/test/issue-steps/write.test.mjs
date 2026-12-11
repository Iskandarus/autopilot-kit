import { TEMP, mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const ISSUE = 7012;
const TEXT = 'a & b ^ c %PATH% "q"\nZz \u043f\u0440\u0438\u0432\u0435\u0442';
const COMMENT = (number) => `gh api --method POST repos/{owner}/{repo}/issues/${number}/comments --input -`;
const PATCH = `gh api --method PATCH repos/{owner}/{repo}/issues/${ISSUE} --input -`;
const RATE_LIMIT = 'gh: API rate limit already exceeded for user ID 1. (HTTP 403)';

const folders = [];
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function bodyFile(text) {
  const folder = mkdtempSync(join(TEMP, 'issue-steps-'));
  folders.push(folder);
  const file = join(folder, 'body.md');
  writeFileSync(file, text);
  return file;
}

const arrange = () => ({ github: fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', title: 'Pause an upload', labels: ['on-hold'], body: 'Old goal' } } }), context: mainFolder() });

for (const number of [ISSUE, 8]) {
  test(`TC-issue-rest-steps-04 comment ${number} sends the text on stdin and nothing of it on the command line`, async () => {
    const { github, context } = arrange();

    const result = await steps.comment(context, [String(number), '--body-file', bodyFile(TEXT)]);

    assert.equal(result.ok, true);
    assert.match(result.url, /issuecomment/);
    assert.deepEqual(github.restCalls.map(({ line, input }) => [line, input]), [[COMMENT(number), JSON.stringify({ body: TEXT })]]);
    assert.deepEqual(github.comments.map(({ issue, body }) => [issue, body]), [[number, TEXT]]);
    assert.equal(github.commands.some((line) => line.includes('-F body') || line.includes('PATH')), false);
  });
}

const BAD_FILES = { 'no --body-file': () => [], 'a missing file': () => ['--body-file', join(TEMP, 'no-such-body.md')], 'a whitespace file': () => ['--body-file', bodyFile(' \n\t\n')] };

for (const [name, extra] of Object.entries(BAD_FILES)) {
  for (const [step, usage, send] of [['comment', /comment <issue> --body-file <file>/, COMMENT(ISSUE)], ['edit-body', /edit-body <issue> --body-file <file>/, PATCH]]) {
    test(`TC-issue-rest-steps-05 ${step} with ${name} answers ok false and sends nothing`, async () => {
      const { github, context } = arrange();

      const result = await steps[step](context, [String(ISSUE), ...extra()]);

      assert.equal(result.ok, false);
      assert.match(result.reason, name === 'a missing file' ? /no-such-body/ : name === 'a whitespace file' ? /empty/ : usage);
      assert.equal(github.restCalls.some(({ line }) => line === send), false);
      assert.deepEqual(github.comments, []);
      assert.equal(github.issues[ISSUE].body, 'Old goal');
    });
  }
}

test('TC-issue-rest-steps-06 edit-body sends the body as JSON on stdin and the next issue read shows it with the same title and labels', async () => {
  const { github, context } = arrange();
  const text = 'New goal\n- [ ] one';

  const result = await steps['edit-body'](context, [String(ISSUE), '--body-file', bodyFile(text)]);
  const read = await steps.issue(context, [String(ISSUE)]);

  assert.equal(result.ok, true);
  assert.deepEqual(github.restCalls.filter(({ line }) => line === PATCH).map(({ input }) => input), [JSON.stringify({ body: text })]);
  assert.deepEqual([read.body, read.title, read.labels], [text, 'Pause an upload', ['on-hold']]);
});

test('TC-issue-rest-steps-03 comment and edit-body refused for the rate limit answer ok false with that text and post and patch nothing', async () => {
  const { github, context } = arrange();
  github.restRefusal = RATE_LIMIT;

  for (const step of ['comment', 'edit-body']) {
    const result = await steps[step](context, [String(ISSUE), '--body-file', bodyFile(TEXT)]);
    assert.equal(result.ok, false);
    assert.match(result.reason, /API rate limit already exceeded/);
  }
  assert.deepEqual(github.comments, []);
  assert.equal(github.issues[ISSUE].body, 'Old goal');
});
