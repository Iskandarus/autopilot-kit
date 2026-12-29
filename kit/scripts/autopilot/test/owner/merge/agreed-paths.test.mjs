import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLOOR, NOT_PLAIN, OWN_PATHS, entryCheck, ownerPaths } from '../../../owner/merge/paths.mjs';

const shownPaths = (config, entries) => ownerPaths(config, [], entries, entries);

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

const withSecurity = (ownerPaths, securityPaths, more = { agreedSecurityPaths: true }) => ({ ...lists(ownerPaths, securityPaths), autoMerge: { ownerPaths, ...more } });

test('with agreedSecurityPaths an entry inside a security path lifts what it covers, letter case and all, also when autoMerge.ownerPaths holds that path', () => {
  for (const listed of [[], ['kit/']]) {
    const match = shownPaths(withSecurity(listed, ['kit/svc/', 'kit/one.mjs']), ['kit/svc/api/', 'kit/one.mjs']);

    for (const path of ['kit/svc/api/a.mjs', 'kit/svc/api/deep/b.mjs', 'kit/one.mjs']) assert.equal(match(path), null, path);
    for (const path of ['kit/svc/b.mjs', 'kit/svc/api', 'kit/svc/API/a.mjs', 'kit/svc/apis/a.mjs']) assert.deepEqual(match(path), { group: 'svc', entry: 'kit/svc/' }, path);
    assert.deepEqual(match('kit/svc/api/../b.mjs'), { group: FLOOR, entry: NOT_PLAIN });
  }
});

test('with agreedSecurityPaths an agreed entry the owner was not shown as a security path lifts none, and one shown but not agreed neither', () => {
  const config = withSecurity(['kit/'], ['kit/svc/']);
  const kept = { group: 'svc', entry: 'kit/svc/' };

  assert.deepEqual(ownerPaths(config, [], ['kit/svc/'])('kit/svc/a.mjs'), kept);
  assert.deepEqual(ownerPaths(config, [], ['kit/svc/', 'kit/svc/b.mjs'], ['kit/svc/b.mjs'])('kit/svc/a.mjs'), kept);
  assert.deepEqual(ownerPaths(config, [], [], ['kit/svc/'])('kit/svc/a.mjs'), kept);
  assert.equal(ownerPaths(config, [], ['kit/svc/', 'kit/svc/b.mjs'], ['kit/svc/b.mjs'])('kit/svc/b.mjs'), null);
});

test('with agreedSecurityPaths every security path that names a file has to hold the agreed entry', () => {
  const config = withSecurity([], ['kit/', 'kit/svc/', '**/*.pem']);

  assert.deepEqual(shownPaths(config, ['kit/'])('kit/svc/a.mjs'), { group: 'svc', entry: 'kit/svc/' });
  assert.deepEqual(entryCheck(config)('kit/'), { ownerOnly: { group: 'svc', entry: 'kit/svc/' } });
  assert.deepEqual(shownPaths(config, ['kit/svc/'])('kit/svc/a.pem'), { group: 'svc', entry: '**/*.pem' });
  assert.equal(shownPaths(config, ['kit/svc/a.pem'])('kit/svc/a.pem'), null);
  for (const entry of ['kit/svc/', 'KIT/svc/a.mjs', 'kit/svc/a.pem', 'certs/a.pem']) assert.deepEqual(entryCheck(config)(entry), { covered: true, security: true }, entry);
  assert.deepEqual(entryCheck(config)('kit/svc'), { ownerOnly: { group: 'svc', entry: 'kit/svc/' } });
});

test('with agreedSecurityPaths a security path that is no plain pattern never lifts, and nothing but true turns it on', () => {
  const broken = withSecurity([], ['kit/svc/', 'notes/ ']);
  assert.deepEqual(shownPaths(broken, ['kit/svc/'])('kit/svc/a.mjs'), { group: 'svc', entry: 'notes/ ' });
  assert.deepEqual(entryCheck(broken)('kit/svc/'), { ownerOnly: { group: 'svc', entry: 'notes/ ' } });

  for (const agreedSecurityPaths of [undefined, false, 'true', 1]) {
    const config = withSecurity(['kit/'], ['kit/svc/'], { agreedSecurityPaths });
    assert.deepEqual(shownPaths(config, ['kit/svc/'])('kit/svc/a.mjs'), { group: 'svc', entry: 'kit/svc/' }, String(agreedSecurityPaths));
    assert.deepEqual(entryCheck(config)('kit/svc/'), { ownerOnly: { group: 'svc', entry: 'kit/svc/' } }, String(agreedSecurityPaths));
  }
});
