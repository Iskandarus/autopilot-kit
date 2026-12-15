import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const PATCH = 'gh api --method PATCH repos/{owner}/{repo}/issues/12 --input -';
const POST = 'gh api --method POST repos/{owner}/{repo}/milestones --input -';
const FORBIDDEN = 'gh: Forbidden (HTTP 403)';
const UNPROCESSABLE = 'gh: Validation Failed (HTTP 422)';

const open = (number, title) => ({ number, title, state: 'open' });
const arrange = (options = {}) => ({ github: fakeGitHub({ journal: [], issues: { 12: { state: 'OPEN', labels: [] } }, ...options }), context: mainFolder() });
const writes = (github) => github.restCalls.filter(({ line }) => !line.startsWith('gh api repos/') && !line.includes('--method GET'));

test('TC-release-milestone-01 sets the milestone with one PATCH and no GraphQL or gh issue command', async () => {
  const { github, context } = arrange();
  github.milestones = [open(2, 'v12.1'), open(3, 'v12.2')];

  const result = await steps.milestone(context, ['12', 'v12.2']);

  assert.deepEqual(result, { ok: true, issue: 12, milestone: 'v12.2' });
  assert.deepEqual(writes(github).map(({ line, input }) => [line, input]), [[PATCH, JSON.stringify({ milestone: 3 })]]);
  assert.equal(github.issues[12].milestone, 3);
  assert.equal(github.commands.some((line) => line.includes('graphql') || line.startsWith('issue ')), false);
});

test('TC-release-milestone-02 finds a closed milestone on page 2 of a state=all read', async () => {
  const { github, context } = arrange();
  github.milestones = Array.from({ length: 100 }, (unused, at) => open(at + 1, `v1.${at}`));
  github.milestones.push({ number: 101, title: 'v12.0.1', state: 'closed' });

  const result = await steps.milestone(context, ['12', 'v12.0.1']);

  assert.deepEqual(result, { ok: true, issue: 12, milestone: 'v12.0.1' });
  const reads = github.restCalls.map(({ line }) => line).filter((line) => line.includes('milestones'));
  assert.equal(reads.length, 2);
  assert.ok(reads.every((line) => line.includes('state=all')));
  assert.deepEqual(reads.map((line) => /(?<!_)page=(\d+)/.exec(line)[1]), ['1', '2']);
  assert.equal(github.issues[12].milestone, 101);
});

test('TC-release-milestone-03 clears the milestone with a null and a repeat is ok', async () => {
  const { github, context } = arrange({ issues: { 12: { state: 'OPEN', labels: [], milestone: 3 } } });
  github.milestones = [open(3, 'v12.2')];

  const first = await steps.milestone(context, ['12', '--clear']);
  const again = await steps.milestone(context, ['12', '--clear']);

  assert.deepEqual(first, { ok: true, issue: 12, milestone: null });
  assert.deepEqual(again, first);
  assert.deepEqual(writes(github).map(({ input }) => input), [JSON.stringify({ milestone: null }), JSON.stringify({ milestone: null })]);
  assert.equal(github.issues[12].milestone, null);
});

test('TC-release-milestone-04 makes a milestone with a JSON body and answers already on a repeat', async () => {
  const { github, context } = arrange();

  const made = await steps.milestone(context, ['--create', 'v12.2', '--description', 'Theme-text', '--due', '2026-12-31']);
  const again = await steps.milestone(context, ['--create', 'v12.2']);

  assert.deepEqual(made, { ok: true, number: 1, title: 'v12.2', url: 'https://github.com/owner/repo/milestone/1' });
  assert.deepEqual(again, { ok: true, already: true, number: 1, title: 'v12.2', url: 'https://github.com/owner/repo/milestone/1' });
  assert.deepEqual(writes(github).map(({ line, input }) => [line, input]), [[POST, JSON.stringify({ title: 'v12.2', description: 'Theme-text', due_on: '2026-12-31T00:00:00Z' })]]);
});

const BAD = {
  'no such milestone': [['12', 'v9.9'], /v9\.9/],
  'a word for the issue': [['abc', 'v12.2'], /Usage: milestone/],
  'no title and no --clear': [['12'], /Usage: milestone/],
  'a title with --clear': [['12', 'v12.2', '--clear'], /Usage: milestone/],
  'a due date that is none': [['--create', 'v12.2', '--due', '2026-13-40'], /2026-13-40/],
  'no title to create': [['--create'], /title.*--create|--create.*title/],
  'an unknown flag to create': [['--create', 'v12.2', '--color', 'red'], /Usage: milestone/],
};

for (const [name, [args, reason]] of Object.entries(BAD)) {
  test(`TC-release-milestone-05 refuses ${name} and sends no write`, async () => {
    const { github, context } = arrange();
    github.milestones = [open(3, 'v12.2')];

    const result = await steps.milestone(context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(writes(github), []);
  });
}

test('TC-release-milestone-06 a refused PATCH or POST answers ok false with the error and changes nothing', async () => {
  const journal = [];
  const { github, context } = arrange({ journal });
  github.milestones = [open(3, 'v12.2')];
  github.restFailures[PATCH] = [FORBIDDEN];
  github.restFailures[POST] = [UNPROCESSABLE];

  const set = await steps.milestone(context, ['12', 'v12.2']);
  const made = await steps.milestone(context, ['--create', 'v12.3']);

  assert.equal(set.ok, false);
  assert.match(set.reason, /HTTP 403/);
  assert.equal(made.ok, false);
  assert.match(made.reason, /HTTP 422/);
  assert.deepEqual(journal, []);
  assert.equal(github.issues[12].milestone, undefined);
  assert.equal(github.milestones.length, 1);
});
