import { DOC, ISSUE, assertCardAndRefusal, docChange } from './support.mjs';
import { HASHES, LINE, LISTED, PATHS, SECURITY, pathsWorld, recordWith, taskLine } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { FLOOR, OWN_PATHS } from '../../../../owner/merge/paths.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const AGREED_FILE = { 'kit/.claude/skills/a.md': 'A skill' };

const ownerPath = (path, group, entry) => `${path} is a path only the owner merges (${group}: ${entry})`;

test('TC-agreed-owner-paths-01 a pull request that changes only the owner paths agreed for 501 is approved without a card and merged by the session', async () => {
  world = await pathsWorld({ files: { [DOC]: docChange(), ...AGREED_FILE, 'kit/.github/pr.md': 'The template' } });
  const [record] = world.records();
  assert.equal(taskLine(record, 501), `Task: 501 core/x-one ${HASHES.tasks[501]} kit/.claude/skills/, kit/.github/pr.md`);
  assert.equal(taskLine(record, 502), `Task: 502 docs/x-docs ${HASHES.tasks[502]}`);
  assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: true, plan: 500, version: 1, by: 'chat', ownerPaths: PATHS });

  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head: world.head });
  assert.deepEqual(world.cards(), []);
  assert.equal((await world.merge()).merged, true);
  assert.equal(world.puts().length, 1);
});

const MOVED = 'A page long enough for git to see that it moved.';

const NOT_AGREED = [
  { name: 'kit/.claude/zz.md changed too', files: { ...AGREED_FILE, 'kit/.claude/zz.md': 'z' }, path: 'kit/.claude/zz.md' },
  { name: 'kit/.github/zz.md changed too', files: { ...AGREED_FILE, 'kit/.github/zz.md': 'z' }, path: 'kit/.github/zz.md', entry: 'kit/.github/' },
  { name: 'a file moved from kit/.github/old.md into the agreed folder', mainFiles: { 'kit/.github/old.md': MOVED }, files: { ...AGREED_FILE, 'kit/.github/old.md': null, 'kit/.claude/skills/old.md': MOVED }, path: 'kit/.github/old.md', entry: 'kit/.github/' },
  { name: 'a file moved out of the agreed folder to kit/.github/new.md', mainFiles: { 'kit/.claude/skills/old.md': MOVED }, files: { ...AGREED_FILE, 'kit/.claude/skills/old.md': null, 'kit/.github/new.md': MOVED }, path: 'kit/.github/new.md', entry: 'kit/.github/' },
  { name: 'kit/.claude/rules/b.md, which only the line of 502 names', other: 'kit/.claude/rules/', files: { ...AGREED_FILE, 'kit/.claude/rules/b.md': 'b' }, path: 'kit/.claude/rules/b.md' },
  { name: 'a file with the name of the agreed folder', files: { 'kit/.claude/skills': 'no folder' }, path: 'kit/.claude/skills' },
  { name: 'the agreed folder in another letter case', files: { 'kit/.claude/Skills/a.md': 'A skill' }, path: 'kit/.claude/Skills/a.md' },
];

for (const { name, path, entry = 'kit/.claude/', ...options } of NOT_AGREED) {
  test(`TC-agreed-owner-paths-02 with ${name} ready posts the card and merge refuses, both naming the path not agreed`, async () => {
    world = await pathsWorld(options);

    const reason = await assertCardAndRefusal(world, { code: 'ownerPath', key: 'sessionMergeOwnerPath', values: { path } });

    assert.equal(reason, ownerPath(path, OWN_PATHS, entry));
  });
}

const LOCK = { 'autopilot-kit.lock.json': JSON.stringify({ files: { 'kit/locked.md': 'a' } }) };

const NEVER_LIFTED = [
  { agreed: 'kit/svc/', path: 'kit/svc/a.mjs', group: SECURITY, entry: 'kit/svc/' },
  { agreed: 'kit/', listed: ['kit/'], path: 'kit/svc/a.mjs', group: SECURITY, entry: 'kit/svc/' },
  { agreed: 'CLAUDE.md', path: 'CLAUDE.md', group: FLOOR, entry: 'CLAUDE.md' },
  { agreed: 'CLAUDE.md', listed: [...LISTED, 'CLAUDE.md'], path: 'CLAUDE.md', group: FLOOR, entry: 'CLAUDE.md' },
  { agreed: 'kit/', listed: ['kit/'], mainFiles: LOCK, path: 'kit/locked.md', group: FLOOR, entry: 'autopilot-kit.lock.json' },
];

for (const { agreed, path, group, entry, listed = LISTED, mainFiles } of NEVER_LIFTED) {
  test(`TC-agreed-owner-paths-03 a record that names ${agreed} for 501, with ${listed.join(', ')} left to the owner, never lifts ${path}`, async () => {
    world = await pathsWorld({ agreed: false, line: agreed, listed, mainFiles, files: { [path]: 'changed' } });
    world.say(recordWith(` ${agreed}`));
    assert.deepEqual((await world.plan('--task', ISSUE)).ownerPaths, [agreed]);

    assert.deepEqual(await world.merge(), { ok: false, code: 'ownerPath', reason: ownerPath(path, group, entry) });
    assert.deepEqual(world.puts(), []);
  });
}

test('a path taken into securityPaths on origin/main after the agreement is refused though the record still names it', async () => {
  world = await pathsWorld({ files: AGREED_FILE, config: { securityPaths: [{ name: OWN_PATHS, paths: ['kit/.claude/skills/'] }] }, agreed: false });
  world.say(recordWith(` ${LINE}`));

  assert.equal((await world.merge()).reason, ownerPath('kit/.claude/skills/a.md', OWN_PATHS, 'kit/.claude/skills/'));
});
