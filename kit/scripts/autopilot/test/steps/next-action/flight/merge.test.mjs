import { ISSUE, ON, commitAll, gitIn, mergeWorld } from '../../../owner/merge/step/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { logEvent } from '../../../../run/events.mjs';

const PR = 7205;
const ROLES = { core: { folders: ['kit/'], description: 'Works in kit/', review: 'reviewer' }, docs: { folders: ['docs/'], description: 'Works on the docs', review: 'lead' } };
let world;

afterEach(() => world.close());

async function approvedWorld() {
  world = await mergeWorld({ pr: PR, autoMerge: ON, config: { flow: { next: true, review: true, launch: true }, roles: ROLES } });
  logEvent(world.root, 'push', { issue: ISSUE, pr: PR, head: world.head, branch: 'core/x-one' });
  const ready = await world.ready();
  assert.equal(ready.ok, true, ready.reason);
  world.github.board.set(ISSUE, 'In review');
}

async function actionNow() {
  const { inFlight } = await world.next();
  const { name, by, reason } = inFlight.find(({ issue }) => issue === ISSUE).action;
  return { named: [name, by], reason };
}

test('TC-next-action-flight-02 a row in In review whose approval for merge is kept at the head: merge, lead, and merge takes it', async () => {
  await approvedWorld();
  const { named, reason } = await actionNow();
  assert.deepEqual(named, ['merge', 'lead'], reason);
  assert.equal(reason, `ready approved the pull request ${PR} at its head for a merge by the session`);
  const merged = await world.merge();
  assert.equal(merged.ok, true, merged.reason);
});

test('an approval merge would refuse now, since main moved after it, gives the row to the Lead with the reason of merge', async () => {
  await approvedWorld();
  commitAll(world.root, { 'docs/x.md': '# X moved' }, 'Move main');
  gitIn(world.root, 'push', '-q', 'origin', 'main');
  const { named, reason } = await actionNow();
  assert.deepEqual(named, ['lead', 'lead']);
  const refused = await world.merge();
  assert.equal(refused.ok, false);
  assert.equal(reason, `merge does not take the approval kept for the pull request ${PR}: ${refused.reason}`);
});

test('an approval of an older head is no approval of the new one, which is reviewed again', async () => {
  await approvedWorld();
  const head = world.pushOneMore();
  logEvent(world.root, 'push', { issue: ISSUE, pr: PR, head, branch: 'core/x-one' });
  assert.deepEqual((await actionNow()).named, ['review', 'reviewer']);
});

test('an approval kept while the worktree holds one more commit gives the row to the Lead: that commit is not pushed', async () => {
  await approvedWorld();
  commitAll(world.worktree, { 'kit/docs/y.md': 'y' }, 'Add y');
  const { named, reason } = await actionNow();
  assert.deepEqual(named, ['lead', 'lead']);
  assert.match(reason, /^its worktree is at \w{7} and the pull request 7205 at \w{7}: push 501$/);
});

test('an approval kept while origin cannot be fetched gives the row to the Lead', async () => {
  await approvedWorld();
  world.github.failing.add('git fetch');
  const { named, reason } = await actionNow();
  assert.deepEqual(named, ['lead', 'lead']);
  assert.match(reason, /^merge does not take the approval kept for the pull request 7205: .*origin could not be fetched/);
});
