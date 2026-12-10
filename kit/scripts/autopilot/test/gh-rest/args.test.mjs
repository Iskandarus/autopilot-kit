import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { readArgs, safeArgs, writeArgs } from '../../gh-rest/rest.mjs';
import { REOPENED_LABEL, addLabel, comment, commentOnce, issueRead, removeLabel } from '../../parallel/issues.mjs';
import { replaceRunner } from '../../shell.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const UNSAFE = /[\s&|<>^%"]/;
const ISSUE = 7012;

afterEach(() => replaceRunner(null));

/** Keeps the arguments of every gh call the fake answers, as the runner gets them. */
function recordGh(github) {
  const fake = replaceRunner(null);
  const seen = [];
  replaceRunner((command, args, options) => {
    if (command === 'gh') seen.push(args);
    return fake(command, args, options);
  });
  return { github, seen };
}

test('every argument the REST helper builds is free of whitespace and of & | < > ^ % "', () => {
  const built = [
    readArgs('repos/{owner}/{repo}/issues/7012'),
    readArgs('repos/{owner}/{repo}/issues/7012/comments', { per_page: 100, page: 2 }),
    writeArgs('POST', 'repos/{owner}/{repo}/issues/7012/comments', { body: 'a & b | "c" 100%' }),
    writeArgs('DELETE', 'repos/{owner}/{repo}/issues/7012/labels/on-hold'),
  ];

  assert.deepEqual(built.flat().filter((arg) => UNSAFE.test(arg)), []);
  assert.deepEqual(built[1], ['api', '--method', 'GET', 'repos/{owner}/{repo}/issues/7012/comments', '-F', 'per_page=100', '-F', 'page=2']);
});

test('every gh argument of the issue, comment and label calls is free of whitespace and shell characters, with the text on stdin', () => {
  const { github, seen } = recordGh(fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [] } } }));
  for (let id = 1; id <= 101; id += 1) github.comments.push({ issue: ISSUE, body: `note ${id} & more`, text: '' });

  issueRead('D:/repo', ISSUE);
  commentOnce('D:/repo', ISSUE, 'Ship it? "yes" | no & 100%', 'question abc');
  comment('D:/repo', ISSUE, 'a < b > c ^ d');
  assert.equal(addLabel('D:/repo', ISSUE, REOPENED_LABEL), true);
  assert.equal(removeLabel('D:/repo', ISSUE, REOPENED_LABEL), true);

  assert.ok(seen.length >= 7, String(seen.length));
  assert.deepEqual(seen.flat().filter((arg) => UNSAFE.test(arg)), []);
  assert.equal(github.commands.some((line) => line.startsWith('gh issue ') || line.startsWith('gh label ')), false);
});

test('an argument the shell would split is refused before any gh call', () => {
  const github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: ['needs review'] } } });

  assert.throws(() => safeArgs(['api', 'repos/{owner}/{repo}/issues/7/comments?per_page=100&page=2']), /holds a space or a shell character/);
  assert.equal(removeLabel('D:/repo', ISSUE, 'needs review'), false);
  assert.deepEqual(github.commands, []);
});
