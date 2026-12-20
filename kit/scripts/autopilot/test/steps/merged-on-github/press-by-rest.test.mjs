import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ISSUE, ON_GITHUB, PR, PRESSED, PRESSED_LATE, mergedPull, mergedWorld, wrapRunner } from './support.mjs';

const { onGitHub, ...FROM_THE_BOT } = ON_GITHUB;
const MERGED_BEFORE = { ...FROM_THE_BOT, sha: null, mergedBefore: true };
const PULL_READ = `gh api repos/{owner}/{repo}/pulls/${PR}`;
const WAITING = ['Waiting for owner', 'flutter'];

let world;

afterEach(() => world.service.close());

/** The world with every closing read counted. */
async function arranged(t, { issueOpen = false, pulls } = {}) {
  world = await mergedWorld(pulls ? { pulls } : {});
  if (issueOpen) world.github.issues[ISSUE].state = 'OPEN';
  let closingReads = 0;
  wrapRunner(t, (answer, { options }) => {
    if (!(options?.input ?? '').includes('closingIssuesReferences')) return answer();
    closingReads += 1;
    return answer();
  });
  return () => closingReads;
}

const press = (data, issue = ISSUE) => world.service.addEvent('merge', { issue, pr: PR, data });
const pullReads = () => world.github.commands.filter((line) => line === PULL_READ).length;
const acked = (event) => world.service.state.events.find(({ id }) => id === event.id).acked;

for (const { name, data, entry } of [{ name: 'that merges', data: PRESSED, entry: FROM_THE_BOT }, { name: 'on a pull request merged before', data: PRESSED_LATE, entry: MERGED_BEFORE }]) {
  test(`TC-merge-reads-by-rest-01 a press ${name} ends its task on a closed issue while every GraphQL call is refused`, async (t) => {
    const closingReads = await arranged(t);
    world.github.limitOut = true;
    const event = press(data);

    const result = await world.next();

    assert.deepEqual([result.merged, result.failed], [[entry], []]);
    assert.deepEqual([world.card(), world.rows(), world.folderStays(), world.branchDeleted()], [['Done', null], [], false, true]);
    assert.deepEqual([acked(event), pullReads(), closingReads()], [true, 1, 0]);
  });
}

const ANSWERING = [
  { name: '7012 open and closed by 7205', issueOpen: true, issue: ISSUE, check: (merged) => assert.deepEqual([merged, world.card()[0], world.rows()], [[FROM_THE_BOT], 'Done', []]) },
  { name: '7012 open and not closed by 7205', issueOpen: true, issue: ISSUE, pulls: { [PR]: mergedPull({ closes: [] }) }, check: ([entry]) => assert.deepEqual([entry.stillOpen, entry.status, world.card()[0]], [true, 'todo', 'Todo']) },
  { name: '7012 closed and an event with no issue', issueOpen: false, issue: null, check: ([entry]) => assert.deepEqual([entry.issue, world.card()[0]], [ISSUE, 'Done']) },
];

for (const { name, issueOpen, issue, pulls, check } of ANSWERING) {
  test(`TC-merge-reads-by-rest-02 with GraphQL answering a press with ${name} asks the closing issues once`, async (t) => {
    const closingReads = await arranged(t, { issueOpen, pulls });
    press(PRESSED, issue);

    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assert.equal(result.merged.length, 1);
    check(result.merged);
    assert.equal(closingReads(), 1);
  });
}

const REFUSED = [
  { name: 'pull request 7205 by REST, with the issue closed,', issueOpen: false, refuse: () => { world.github.restFailures[PULL_READ] = ['refused by the test']; }, lift: () => { delete world.github.restFailures[PULL_READ]; } },
  { name: 'the closing issues, with the issue open,', issueOpen: true, refuse: () => { world.github.limitOut = true; }, lift: () => { world.github.limitOut = false; } },
];

for (const { name, issueOpen, refuse, lift } of REFUSED) {
  test(`TC-merge-reads-by-rest-03 a press whose read of ${name} is refused leaves the event and the task for the next next`, async (t) => {
    await arranged(t, { issueOpen });
    refuse();
    const event = press(PRESSED);

    const failed = await world.next();

    assert.deepEqual(failed.failed.map(({ id, kind, carriedOut }) => [id, kind, carriedOut]), [[event.id, 'merge', undefined]]);
    assert.deepEqual([failed.merged, acked(event), world.pulledMain()], [[], false, 0]);
    assert.deepEqual([world.folderStays(), world.card(), world.rows()], [true, WAITING, [ISSUE]]);

    lift();
    const result = await world.next();

    assert.deepEqual([result.merged, result.failed, world.card()[0]], [[FROM_THE_BOT], [], 'Done']);
  });
}

test('TC-fake-limit-out-03 the fake itself refuses the closing issues of a press under a spent limit, and the wrapper only counts the read', async (t) => {
  const closingReads = await arranged(t, { issueOpen: true });
  world.github.limitOut = true;
  const event = press(PRESSED);

  const refused = await world.next();

  assert.deepEqual(refused.failed.map(({ id }) => id), [event.id]);
  assert.deepEqual(refused.merged, []);
  assert.ok(closingReads() >= 1);

  world.github.limitOut = false;
  const result = await world.next();

  assert.deepEqual(result.failed, []);
  assert.equal(result.merged.length, 1);
});
