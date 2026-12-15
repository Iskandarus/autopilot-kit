import './support.mjs';
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { reviewOf } from '../../../owner/merge/review.mjs';
import { PR, pullRequest } from './support.mjs';

let it;
const verdict = (...args) => steps.verdict(it.repos.context, args.map(String));
const headNow = () => it.github.pulls[PR].head;
const wellFormed = (result) => `Review verdict: ${result}\nHead: ${headNow()}\nPatch: ${it.patchOf(headNow())}\nBy: reviewer`;
const reviewed = () => reviewOf(it.repos.root, PR);

beforeEach(() => { it = pullRequest(); });
afterEach(() => replaceRunner(null));

test('TC-review-verdict-05 a pass of another account after a real fail does not count', async () => {
  await verdict(PR, 'fail', headNow());
  it.say(wellFormed('pass'), { author: 'someone-else' });

  const read = reviewed();

  assert.equal(read.reviewed, false);
  assert.equal(read.verdict, 'fail');
});

test('TC-review-verdict-05 a fail edited into a pass after it was posted does not count', async () => {
  await verdict(PR, 'fail', headNow());
  it.github.comments.at(-1).body = wellFormed('pass');
  it.github.comments.at(-1).editedAt = '2026-12-15T11:00:00Z';

  assert.equal(reviewed().reviewed, false);
});

test('TC-review-verdict-05 a pass is not reviewed when the signed-in account cannot be read', async () => {
  await verdict(PR, 'pass', headNow());
  assert.equal(reviewed().reviewed, true);
  it.github.restFailures['gh api user'] = ['Resource not accessible by integration (HTTP 403)'];

  const read = reviewed();

  assert.equal(read.reviewed, false);
  assert.match(read.reason, /signed-in account cannot be read/);
});

test('TC-review-verdict-06 a longer comment that quotes the old pass does not count, and the newest verdict is still the fail', async () => {
  await verdict(PR, 'pass', headNow());
  await verdict(PR, 'fail', headNow());
  it.say(`I reread this. The old verdict was:\n\n${wellFormed('pass')}\n\nbut the code moved.`);
  it.say(`${wellFormed('pass')}\nplus a line of prose`);

  const read = reviewed();

  assert.equal(read.reviewed, false);
  assert.equal(read.verdict, 'fail');
});

const EDITED_AT = '2026-12-15T11:00:00Z';

test('TC-review-verdict-08 a fail edited to add a reason is not reviewed, the older pass does not count again', async () => {
  await verdict(PR, 'pass', headNow());
  await verdict(PR, 'fail', headNow());
  it.github.comments.at(-1).body = `${it.github.comments.at(-1).body}\nReason: the tests are weak.`;
  it.github.comments.at(-1).editedAt = EDITED_AT;

  const read = reviewed();

  assert.equal(read.reviewed, false);
  assert.match(read.reason, /names no patch/);
});

test('TC-review-verdict-08 a fail edited into other text is not reviewed', async () => {
  await verdict(PR, 'pass', headNow());
  await verdict(PR, 'fail', headNow());
  it.github.comments.at(-1).body = 'Looks fine to me.';
  it.github.comments.at(-1).editedAt = EDITED_AT;

  assert.equal(reviewed().reviewed, false);
});

test('TC-review-verdict-08 an edited comment older than the newest unedited verdict does not hide it', async () => {
  await verdict(PR, 'fail', headNow());
  it.github.comments.at(-1).body = 'Withdrawn.';
  it.github.comments.at(-1).editedAt = EDITED_AT;
  await verdict(PR, 'pass', headNow());

  assert.equal(reviewed().reviewed, true);
});
