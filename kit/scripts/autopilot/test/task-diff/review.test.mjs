import { DIFFERS, PR, BRANCH, pullRequest } from '../owner/merge/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { reviewOf } from '../../owner/merge/review.mjs';
import { verdictComment } from '../../owner/merge/verdict.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { gitIn } from '../clean/support.mjs';
import { CHANGED, FILE, MOVES, ON_MAIN, oldPatchId } from './carry.mjs';

const KEPT = { reviewed: true, verdict: 'pass', reason: null };
const LOST = { reviewed: false, verdict: 'pass', reason: DIFFERS };

let it;
const git = (...args) => gitIn(it.repos.root, ...args);
const review = () => reviewOf(it.repos.root, PR);

beforeEach(() => { it = pullRequest(); });
afterEach(() => replaceRunner(null));

function push(file, content) {
  it.write(file, content);
  const head = it.commit(`Change ${file}`);
  it.headIs(head);
  return head;
}

async function pass(head) {
  const posted = await steps.verdict(it.repos.context, [String(PR), 'pass', head]);
  assert.equal(posted.ok, true, posted.reason);
  assert.deepEqual(review(), KEPT);
}

function moveMain(file, content) {
  git('checkout', '-q', 'main');
  it.write(file, content);
  it.advanceOrigin(it.commit(`Change ${file} on main`));
  git('checkout', '-q', BRANCH);
}

function rebase() {
  git('rebase', '-q', 'main');
  it.headIs(git('rev-parse', 'HEAD'));
}

function changeLongFile() {
  moveMain(FILE, ON_MAIN);
  rebase();
  return push(FILE, CHANGED);
}

const WHITESPACE = [
  ['the indent gone', 'if a:\nb = 1\n'],
  ['a deeper indent', 'if a:\n    b = 1\n'],
  ['a tab for the indent', 'if a:\n\tb = 1\n'],
  ['a space at the end', 'if a:\n  b = 1 \n'],
  ['CRLF for LF', 'if a:\r\n  b = 1\r\n'],
  ['no newline at the end of the file', 'if a:\n  b = 1'],
];

for (const [name, content] of WHITESPACE) {
  test(`TC-verdict-sees-whitespace-01 a pass does not count for a head that differs in ${name}`, async () => {
    await pass(push('job.py', 'if a:\n  b = 1\n'));

    push('job.py', content);

    assert.deepEqual(review(), LOST);
  });
}

for (const { name, file, content } of MOVES) {
  test(`TC-verdict-sees-whitespace-03 a review pass is kept over a rebase on a main with ${name}`, async () => {
    const reviewed = changeLongFile();
    await pass(reviewed);

    moveMain(file, content);
    rebase();

    assert.notEqual(it.github.pulls[PR].head, reviewed);
    assert.deepEqual(review(), KEPT);
  });
}

test('TC-verdict-sees-whitespace-04 a review pass with the older patch id counts for its own head and not after a rebase', () => {
  const head = changeLongFile();
  it.say(verdictComment({ result: 'pass', head, patch: oldPatchId(it.repos.root, head) }));
  assert.deepEqual(review(), KEPT);

  moveMain(MOVES[0].file, MOVES[0].content);
  rebase();

  assert.deepEqual(review(), LOST);
});

test('TC-verdict-sees-whitespace-06 a pass does not count for a head with another byte that is not valid UTF-8', async () => {
  await pass(push('names.txt', Buffer.from([0xe0, 0x0a])));

  push('names.txt', Buffer.from([0xe1, 0x0a]));

  assert.deepEqual(review(), LOST);
});

test('TC-verdict-sees-whitespace-07 a pass does not count for a head with other text after a NUL byte', async () => {
  const withAllowed = (who) => `${'a line of text\n'.repeat(600)}key\0allow=${who}\n`;
  await pass(push('keys.txt', withAllowed('1')));

  push('keys.txt', withAllowed('everyone'));

  assert.deepEqual(review(), LOST);
});

const BINARY = Buffer.from([0x89, 0x00, 0x01, 0x02]);
const makeExecutable = (file, sign) => git('update-index', `--chmod=${sign}x`, file);

const AFTER_A_BINARY = [
  { name: 'a binary', first: () => addFile('b.bin', BINARY), then: () => git('mv', 'b.bin', 'c.bin') },
  { name: 'an empty file', first: () => addFile('b.txt', ''), then: () => git('mv', 'b.txt', 'c.txt') },
  {
    name: 'a pure mode change of one of two scripts',
    first: () => makeExecutable('b.sh', '+'),
    then: () => {
      makeExecutable('b.sh', '-');
      makeExecutable('c.sh', '+');
    },
  },
];

function addFile(file, content) {
  it.write(file, content);
  git('add', file);
}

function commitStaged() {
  git('commit', '-q', '-m', 'Change the second file');
  const head = git('rev-parse', 'HEAD');
  it.headIs(head);
  return head;
}

for (const { name, first, then } of AFTER_A_BINARY) {
  test(`TC-verdict-sees-whitespace-08 a pass does not count when the path beside a binary is another one: ${name}`, async () => {
    moveMain('b.sh', 'echo\n');
    moveMain('c.sh', 'echo\n');
    rebase();
    addFile('a.bin', BINARY);
    first();
    await pass(commitStaged());

    then();
    commitStaged();

    assert.deepEqual(review(), LOST);
  });
}
