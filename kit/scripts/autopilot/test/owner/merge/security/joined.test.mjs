import { PR, assertCardAndRefusal, commitAll, gitIn } from '../step/support.mjs';
import { PRESSED_AT } from '../../plan/card/support.mjs';
import { russianFor } from '../../plan/chat/support.mjs';
import { PARENT } from '../../plan/support.mjs';
import { HASHES, MAY_AGREE, SECURITY, SVC, SVC_FILE, pathsWorld } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

const CONFIG = 'autopilot.config.json';
const KEPT = { code: 'ownerPath', key: 'sessionMergeOwnerPath', values: { path: SVC_FILE } };
const REASON = 'kit/svc/a.mjs is a path only the owner merges (the service: kit/svc/)';
const REFUSED = { ok: false, code: 'ownerPath', reason: REASON };
const LINE = 'Security paths: kit/svc/';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const given = () => russianFor({ ...HASHES, ownerPaths: { 501: [SVC] } });

const lastLines = () => world.records().map((record) => record.split('\n').at(-1));

/** The world whose origin/main leaves kit/svc/ to the owner as an ordinary owner path that 501 names. */
const ordinaryWorld = (more) => pathsWorld({ setting: MAY_AGREE, listed: [SVC], line: SVC, config: { securityPaths: [] }, files: { [SVC_FILE]: 'a' }, ...more });

/** Writes `securityPaths` into the configuration of main on the remote, which this computer has not fetched. */
function listOnRemote(securityPaths) {
  const { root, origin } = world;
  const written = JSON.parse(readFileSync(join(root, CONFIG), 'utf8'));
  commitAll(root, { [CONFIG]: JSON.stringify({ ...written, securityPaths }) }, 'List the security paths');
  gitIn(root, 'push', '-q', origin, 'main');
}

const joinOnRemote = () => listOnRemote([{ name: SECURITY, paths: [SVC] }]);

const fetchMain = () => gitIn(world.root, 'fetch', '-q', 'origin');

function rebase() {
  const { worktree, origin, github } = world;
  gitIn(worktree, 'rebase', '-q', 'origin/main');
  gitIn(worktree, 'push', '-q', '--force', origin, 'HEAD');
  world.head = gitIn(worktree, 'rev-parse', 'HEAD');
  github.pulls[PR].head = world.head;
}

for (const [when, beforePress, afterPress] of [['before', fetchMain, () => {}], ['after', () => {}, fetchMain]]) {
  test(`a security path only the remote lists when the plan is proposed goes to the owner with no mark, and the session does not merge it, with main fetched ${when} the press`, async () => {
    world = await ordinaryWorld({ agreed: false });
    joinOnRemote();
    assert.equal((await world.withFile('--propose', given())).ok, true);
    beforePress();
    assert.equal((await world.press()).plansAgreed[0].version, 1);
    afterPress();
    rebase();

    assert.deepEqual(lastLines(), [`Task: 502 docs/x-docs ${HASHES.tasks[502]}`]);
    assert.equal(await assertCardAndRefusal(world, KEPT), REASON);
  });
}

test('an ordinary owner path that joins the security paths after its agreement waits for the owner, also once the new plan is declined, until a version that shows it as one is agreed', async () => {
  world = await ordinaryWorld();
  joinOnRemote();
  fetchMain();
  rebase();
  assert.deepEqual(await world.merge(), REFUSED);

  assert.equal((await world.withFile('--propose', given())).ok, true);
  assert.deepEqual(await world.merge(), REFUSED);
  world.service.addEvent('plan_declined', { at: PRESSED_AT, data: { plan: PARENT } });
  assert.deepEqual((await world.next()).plansDeclined, [{ plan: PARENT }]);
  assert.equal(await assertCardAndRefusal(world, KEPT), REASON);

  assert.deepEqual(await world.withFile('--agreed-in-chat', given()), { ok: true, plan: PARENT, version: 2, tasks: 2, told: true });
  assert.deepEqual(lastLines(), [`Task: 502 docs/x-docs ${HASHES.tasks[502]}`, LINE]);
  assert.deepEqual(await world.withFile('--agreed-in-chat', given()), { ok: true, version: 2, again: true });
  assert.equal((await world.ready()).merge, 'session');
  assert.equal((await world.merge()).merged, true);
});

test('the press records the security paths the card showed, not those origin/main lists when next takes it', async () => {
  world = await ordinaryWorld({ agreed: false, config: { securityPaths: [{ name: SECURITY, paths: [SVC] }] } });
  assert.equal((await world.withFile('--propose', given())).ok, true);
  listOnRemote([]);
  fetchMain();

  await world.press();

  assert.deepEqual(lastLines(), [LINE]);
});
