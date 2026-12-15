import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const REPO = 'repos/{owner}/{repo}';

async function refused(args) {
  const github = fakeGitHub();
  const result = await steps.read(mainFolder(), args);
  assert.equal(result.ok, false);
  assert.deepEqual(github.commands, []);
  return result.reason;
}

const closed = (endpoint) => `read refuses "${endpoint}": it is not a readable address of this repository.`;

for (const endpoint of [
  `${REPO}/actions/secrets`, `${REPO}/hooks`, `${REPO}/keys`, `${REPO}/collaborators`, 'orgs/acme/members', 'graphql',
  `${REPO}/issues/1/../../hooks`, `https://api.github.com/${REPO}/issues/1`, `/${REPO}/issues/1`, `${REPO}/issues/1 x`, `${REPO}/issues/1&x`,
  `${REPO}/issues/1%2F`, `${REPO}/issues/1#x`, `${REPO}/actions/runs/1/logs`, `${REPO}/actions/variables`, `${REPO}/issues/0`, `${REPO}/dependabot/alerts`,
  `${REPO}/contents/..`, 'users/someone', 'repos/{owner}', `${REPO}/`,
]) {
  test(`TC-read-github-03 read of ${endpoint} is refused as a closed address and sends nothing`, async () => {
    assert.equal(await refused([endpoint]), closed(endpoint));
  });
}

test('TC-read-github-03 read of another repository is refused with its own reason', async () => {
  assert.equal(await refused(['repos/other/thing/issues/1']), 'read refuses "repos/other/thing/issues/1": it reads only the repository of the project.');
});

for (const flag of ['-X', '--method', '-f', '-F', '--input', '--hostname', '--paginate', '--jq', '--param=a=b']) {
  test(`TC-read-github-04 read with ${flag} is refused and sends nothing`, async () => {
    assert.equal(await refused([`${REPO}/issues/1`, flag, 'x']), `read takes an endpoint and --param name=value only; "${flag}" is not accepted.`);
    assert.equal(await refused([flag, `${REPO}/issues/1`]), `read takes an endpoint and --param name=value only; "${flag}" is not accepted.`);
  });
}

test('TC-read-github-04 an @ value, a param with no = and a bad name are refused', async () => {
  const endpoint = `${REPO}/issues/1`;
  assert.equal(await refused([endpoint, '--param', 'body=@/etc/hosts']), 'read refuses --param body=@/etc/hosts: a value may not start with @.');
  assert.equal(await refused([endpoint, '--param', 'flag']), 'read refuses --param flag: it is not name=value.');
  assert.equal(await refused([endpoint, '--param']), 'read refuses --param: it is not name=value.');
  assert.match(await refused([endpoint, '--param', '1a=2']), /the name is not a plain name/);
  assert.match(await refused([endpoint, '--param', 'a b=2']), /the name is not a plain name/);
  assert.match(await refused([endpoint, '--param', 'a=b c']), /may not hold a space or a shell character/);
  assert.match(await refused([endpoint, '--param', 'a=b&c']), /may not hold a space or a shell character/);
});

test('TC-read-github-04 an endpoint with a query is refused and so are a missing and a second endpoint', async () => {
  const endpoint = `${REPO}/issues/1?per_page=1`;
  assert.equal(await refused([endpoint]), `read refuses "${endpoint}": put query parameters in --param, not in the endpoint.`);
  assert.match(await refused([]), /Usage: read <endpoint>/);
  assert.match(await refused([`${REPO}/tags`, `${REPO}/labels`]), /Usage: read <endpoint>/);
});
