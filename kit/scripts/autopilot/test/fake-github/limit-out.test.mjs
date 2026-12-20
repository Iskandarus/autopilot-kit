import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMIT_OUT } from '../support/board/fake-board.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { run } from '../../shell.mjs';

const ISSUE = 7012;
const PR = 7205;
const VARIABLES = { owner: 'example-owner', name: 'example-repo', number: PR };

const graphql = (query, variables) => run('gh', ['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query, variables }) });

const READS = [
  { name: 'the issues 7205 closes', send: () => graphql('query { repository { pullRequest { closingIssuesReferences(first: 10) { nodes { number } } } } }', VARIABLES) },
  { name: 'what closed issue 7012', send: () => graphql('query { repository { issue { timelineItems(itemTypes:[CLOSED_EVENT]) { nodes { x } } } } }', { ...VARIABLES, number: ISSUE }) },
  { name: 'the batched rows of the roadmap', send: () => graphql(`query { repository { i0: issue(number: ${ISSUE}) { projectItems(first: 20) { nodes { id } } } } }`, VARIABLES) },
  { name: 'the card of 7012', send: () => run('gh', ['api', 'graphql', '-F', 'query=@-', '-F', 'owner=example-owner', '-F', 'name=example-repo', '-F', `number=${ISSUE}`], { input: 'query { card }' }) },
];

const arranged = () => fakeGitHub({ issues: { [ISSUE]: { state: 'CLOSED' } }, board: { [ISSUE]: 'Done' }, pulls: { [PR]: { branch: 'core/pause', state: 'MERGED', closes: [ISSUE] } } });

for (const { name, send } of READS) {
  test(`TC-fake-limit-out-01 with the limit spent ${name} is refused with the text of the limit`, () => {
    const github = arranged();
    github.limitOut = true;

    const answer = send();

    assert.deepEqual([answer.ok, answer.stderr.includes(LIMIT_OUT)], [false, true]);
  });
}

test('TC-fake-limit-out-01 every refused read has the same stderr', () => {
  const github = arranged();
  github.limitOut = true;

  const stderrs = new Set(READS.map(({ send }) => send().stderr.replace(/ \(tried \d+ times\)$/, '')));

  assert.deepEqual([...stderrs], [`refused by the test: ${LIMIT_OUT}`]);
});

test('TC-fake-limit-out-02 with the limit back the issues 7205 closes are answered and name 7012', () => {
  const github = arranged();
  github.limitOut = true;
  github.limitOut = false;

  const answer = READS[0].send();

  assert.equal(answer.ok, true);
  assert.deepEqual(JSON.parse(answer.stdout).data.repository.pullRequest.closingIssuesReferences.nodes.map((node) => node.number), [ISSUE]);
});
