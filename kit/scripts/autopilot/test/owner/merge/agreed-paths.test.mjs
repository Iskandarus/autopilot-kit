import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLOOR, NOT_PLAIN, OWN_PATHS, entryCheck, ownerPaths } from '../../../owner/merge/paths.mjs';

const lists = (ownerPaths, securityPaths = [], hooksPath = null) => ({ securityPaths: securityPaths.map((paths) => ({ name: 'svc', paths: [paths] })), hooksPath, autoMerge: { ownerPaths } });

test('an agreed entry lifts exactly the files it names of autoMerge.ownerPaths, and a path not in the plain form of git never', () => {
  const match = ownerPaths(lists(['kit/.claude/']), [], ['kit/.claude/skills/', 'kit/.claude/a.md']);

  for (const path of ['kit/.claude/skills/a.md', 'kit/.claude/skills/deep/b.md', 'kit/.claude/a.md']) assert.equal(match(path), null, path);
  for (const path of ['kit/.claude', 'kit/.claude/skills', 'kit/.claude/skillset/a.md', 'kit/.claude/a.md/b', 'kit/.claude/A.md', 'Kit/.claude/skills/a.md']) assert.deepEqual(match(path), { group: OWN_PATHS, entry: 'kit/.claude/' }, path);
  for (const path of ['kit/.claude/skills/../b.md', 'kit/.claude/skills/', 'kit/.claude/skills/a~1.md']) assert.deepEqual(match(path), { group: FLOOR, entry: NOT_PLAIN }, path);
});

test('an entry of autoMerge.ownerPaths that is no plain path never lifts, and no entry can be agreed while it stands', () => {
  const config = lists(['notes/ ', 'kit/.claude/']);

  assert.deepEqual(ownerPaths(config, [], ['kit/.claude/'])('kit/.claude/a.md'), { group: OWN_PATHS, entry: 'notes/ ' });
  assert.deepEqual(entryCheck(config)('kit/.claude/'), { ownerOnly: { group: OWN_PATHS, entry: 'notes/ ' } });
});

test('a folder is refused when it is, holds or lies in a path that never lifts, in any letter case', () => {
  const check = entryCheck(lists(['kit/', 'tools/'], ['kit/svc/api/', 'kit/one.mjs'], 'tools/hooks'), ['kit/Locked/a.md']);

  for (const entry of ['kit/', 'kit/SVC/', 'kit/svc/api/', 'kit/svc/api/v1/', 'kit/one.mjs/', 'kit/one.mjs', 'kit/svc/api']) assert.equal(check(entry).ownerOnly?.group, entry === 'kit/' ? FLOOR : 'svc', entry);
  assert.deepEqual(check('kit/locked/'), { ownerOnly: { group: FLOOR, entry: 'autopilot-kit.lock.json' } });
  assert.deepEqual(check('tools/'), { ownerOnly: { group: FLOOR, entry: 'tools/hooks/' } });
  for (const entry of ['kit/svcs/', 'kit/svc/apis.md', 'kit/lock/', 'tools/a.mjs', 'KIT/docs/']) assert.deepEqual(check(entry), { covered: true }, entry);
});

test('a pattern with a suffix refuses a file it matches and no folder, and a file of autoMerge.ownerPaths covers only itself', () => {
  const check = entryCheck(lists(['kit/', 'a.json'], ['**/*.pem']));

  assert.deepEqual(check('kit/x.pem'), { ownerOnly: { group: 'svc', entry: '**/*.pem' } });
  assert.deepEqual(check('kit/keys/'), { covered: true });
  assert.deepEqual(check('a.json'), { covered: true });
  for (const entry of ['a.json/', 'a.jsonx', 'kit', 'b/']) assert.deepEqual(check(entry), { covered: false }, entry);
});
