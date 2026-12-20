import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { config } from '../../config/active.mjs';

const REPO = 'repos/{owner}/{repo}';
const ISSUE = 7012;

test('TC-read-github-01 read of an issue answers its JSON in body from one GET', async () => {
  const github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', title: 'Pause an upload', labels: [], body: 'Goal: pause' } } });

  const result = await steps.read(mainFolder(), [`${REPO}/issues/${ISSUE}`]);

  assert.equal(result.ok, true);
  assert.equal(result.truncated, false);
  assert.equal(JSON.parse(result.body).title, 'Pause an upload');
  assert.equal(result.hint, undefined);
  assert.deepEqual(github.commands, [`gh api ${REPO}/issues/${ISSUE}`]);
});

const LISTS = {
  tags: [{ name: 'v12' }, { name: 'v11' }],
  milestones: [{ title: 'Release 3' }],
  'pulls/55/comments': [{ id: 1, user: { login: 'the-owner' }, author_association: 'OWNER', body: 'nit' }],
};

for (const [path, list] of Object.entries(LISTS)) {
  test(`TC-read-github-02 read of ${path} with --param per_page=50 answers the list as a GET with -F`, async () => {
    const github = fakeGitHub();
    github.lists = LISTS;

    const result = await steps.read(mainFolder(), [`${REPO}/${path}`, '--param', 'per_page=50']);

    assert.equal(result.ok, true);
    assert.deepEqual(JSON.parse(result.body), list);
    assert.deepEqual(github.commands, [`gh api --method GET ${REPO}/${path} -F per_page=50`]);
  });
}

test('TC-read-github-02 read of rate_limit with no param is the bare command', async () => {
  const github = fakeGitHub();

  const result = await steps.read(mainFolder(), ['rate_limit']);

  assert.equal(result.ok, true);
  assert.deepEqual(github.commands, ['gh api rate_limit']);
});

test('TC-read-github-02 read of the literal repository of the configuration is open too', async () => {
  const github = fakeGitHub();
  github.lists = LISTS;

  const result = await steps.read(mainFolder(), [`repos/${config().repository}/tags`]);

  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(result.body), LISTS.tags);
});

test('TC-read-github-02 a failed call answers ok false with gh\'s error line', async () => {
  const github = fakeGitHub();
  github.restFailures[`gh api ${REPO}/issues/9999`] = ['gh: Not Found (HTTP 404)'];

  const result = await steps.read(mainFolder(), [`${REPO}/issues/9999`]);

  assert.equal(result.ok, false);
  assert.match(result.reason, /HTTP 404/);
});

test('TC-read-github-05 an answer past the limit is cut on a character boundary with its size and a hint', async () => {
  const github = fakeGitHub();
  github.lists = { 'pulls/55/comments': Array.from({ length: 3000 }, (_, id) => ({ id, user: { login: 'the-owner' }, author_association: 'OWNER', body: '\u044f'.repeat(20) })) };
  const full = Buffer.byteLength(JSON.stringify(github.lists['pulls/55/comments']));

  const result = await steps.read(mainFolder(), [`${REPO}/pulls/55/comments`]);

  assert.equal(result.ok, true);
  assert.equal(result.truncated, true);
  assert.equal(result.bytes, full);
  assert.ok(result.shown <= 30000 && result.shown > 29990);
  assert.equal(Buffer.byteLength(result.body), result.shown);
  assert.equal(result.body.includes('\uFFFD'), false);
  assert.match(result.hint, /--param per_page=<n> --param page=<n>/);
});

test('TC-read-github-05 an answer of 200 bytes is whole with no hint', async () => {
  const github = fakeGitHub();
  github.lists = { tags: [{ name: 'x'.repeat(180) }] };

  const result = await steps.read(mainFolder(), [`${REPO}/tags`]);

  assert.equal(result.truncated, false);
  assert.equal(result.hint, undefined);
  assert.equal(result.bytes, Buffer.byteLength(result.body));
  assert.ok(result.bytes >= 190 && result.bytes <= 210);
});

test('TC-read-github-06 the ban on gh api stays and the skill names read where it says gh api is denied', () => {
  const settings = JSON.parse(readFileSync(new URL('../../settings.json', import.meta.url), 'utf8'));
  const skill = readFileSync(new URL('../../../../.claude/skills/autopilot/SKILL.md', import.meta.url), 'utf8').split('\n');

  assert.equal(settings.permissions.deny.filter((rule) => rule.includes('gh api')).join('|'), 'Bash(gh api *)');
  assert.ok(skill.some((line) => line.startsWith('| `read <endpoint>')));
  const denied = skill.filter((line) => line.includes('`gh api` is denied'));
  assert.ok(denied.length >= 2);
  for (const line of denied) assert.match(line, /`read`/);
});
