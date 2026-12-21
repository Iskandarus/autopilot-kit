import { ISSUE, PR, commitAll, gitIn, mergeWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const headReason = (now, checked) => `The head of pull request #${PR} is ${now} now, not the checked ${checked}: call ready again.`;

async function approved() {
  world = await mergeWorld();
  assert.equal((await world.ready()).merge, 'session');
}

test('TC-merge-agreed-plan-03 a head that became K after ready merges nothing and asks for ready again', async () => {
  await approved();
  const moved = world.pushOneMore();

  assert.deepEqual(await world.merge(), { ok: false, retry: true, reason: headReason(moved, world.head) });
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-03 a main that ls-remote names as C after ready sends no PUT and asks for a rebase', async () => {
  await approved();
  const moved = commitAll(world.root, { 'kit/docs/z.md': 'z' }, 'Move main');
  gitIn(world.root, 'push', '-q', 'origin', 'main');

  assert.deepEqual(await world.merge(), { ok: false, retry: true, reason: `main moved to ${moved} while the merge was asked: rebase on origin/main, push and call ready again.` });
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-03 a 409 of GitHub to the PUT merges nothing and names the head it has now', async () => {
  await approved();
  const moved = commitAll(world.worktree, { 'kit/docs/y.md': 'y' }, 'Add y');
  world.github.beforeMerge = () => { world.github.pulls[PR].head = moved; };

  assert.deepEqual(await world.merge(), { ok: false, retry: true, reason: headReason(moved, world.head) });
  assert.deepEqual(world.puts().map(({ body }) => body.sha), [world.head]);
  assert.equal(world.github.pulls[PR].state ?? 'OPEN', 'OPEN');
});

const noGate = (head) => ({ ok: false, reason: `No passed ready gate for ${head} of pull request #${PR}: run ready ${ISSUE} ${PR} first.` });

test('TC-merge-agreed-plan-06 merge with no ready before refuses and sends no PUT', async () => {
  world = await mergeWorld();

  assert.deepEqual(await world.merge(), noGate(world.head));
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-06 merge after a ready that passed only on an older head refuses and sends no PUT', async () => {
  await approved();
  const newer = world.pushOneMore();
  assert.equal((await world.call('verdict', PR, 'pass', newer)).ok, true);
  world.github.pulls[PR].body = '## Done\n\n- [ ] AC1 covered\n';
  assert.equal((await world.ready()).ok, false);

  assert.deepEqual(await world.merge(), noGate(newer));
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-06 merge without the pull request refuses with its usage', async () => {
  world = await mergeWorld();

  assert.deepEqual(await world.call('merge', ISSUE), { ok: false, reason: 'Usage: merge <issue> <pr>' });
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-06 merge after a ready on the same head that a gate now refuses sends no PUT', async () => {
  await approved();
  world.github.pulls[PR].body = '## Done\n\n- [ ] AC1 covered\n';
  assert.equal((await world.ready()).ok, false);

  assert.deepEqual(await world.merge(), noGate(world.head));
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-06 merge whose pull request cannot be read answers unread with retry and sends no PUT', async () => {
  await approved();
  world.github.restRefusal = 'gh: Server Error (HTTP 502)';

  const answer = await world.merge();

  assert.deepEqual({ ok: answer.ok, code: answer.code, retry: answer.retry }, { ok: false, code: 'unread', retry: true });
  assert.match(answer.reason, /HTTP 502/);
  assert.deepEqual(world.puts(), []);
});

test('TC-merge-agreed-plan-06 merge at a head whose change cannot be read here answers unread and sends no PUT', async () => {
  world = await mergeWorld();
  world.github.pulls[PR].head = 'f'.repeat(40);

  const answer = await world.merge();

  assert.deepEqual({ ok: answer.ok, code: answer.code, retry: answer.retry }, { ok: false, code: 'unread', retry: undefined });
  assert.match(answer.reason, /cannot be read here/);
  assert.deepEqual(world.puts(), []);
});
