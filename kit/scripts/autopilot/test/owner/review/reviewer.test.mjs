import { DOC, ISSUE, gitIn, lines, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const answered = (by, tier, reason) => ({ ok: true, issue: ISSUE, head: world.headNow(), by, tier, reason });

const LEAD_REASON = (count) => `${count} changed lines, no path the reviewer reviews and no security path`;
const NEW_DOC = 'docs/new.md';

const EXAMPLES = [
  { name: '60 lines of docs', files: { [NEW_DOC]: lines(60) }, by: 'lead', tier: null, reason: LEAD_REASON(60) },
  { name: '61 lines of docs', files: { [NEW_DOC]: lines(61) }, by: 'reviewer', tier: 'main', reason: '61 changed lines, over the 60 of the light path' },
  { name: '3 lines of a role the reviewer reviews', files: { 'kit/docs/new.md': lines(3) }, by: 'reviewer', tier: 'main', reason: 'kit/docs/new.md belongs to the role core, whose review is reviewer' },
  { name: '1 line of a security path', files: { 'kit/gate/a.mjs': 'one' }, by: 'reviewer', tier: 'strong', reason: 'kit/gate/a.mjs is a security path (the gates)' },
  { name: '10 lines of a file of no role', files: { 'README.md': lines(10) }, by: 'lead', tier: null, reason: LEAD_REASON(10) },
];

for (const { name, files, by, tier, reason } of EXAMPLES) {
  test(`TC-review-by-code-01 reviewer names who reviews ${name}`, async () => {
    world = await reviewWorld({ files });

    assert.deepEqual(await world.reviewer(), answered(by, tier, reason));
  });
}

test('TC-review-by-code-01 60 changed lines are added and deleted ones together', async () => {
  world = await reviewWorld({ mainFiles: { 'docs/x.md': lines(40) }, files: { 'docs/x.md': lines(30, 'new') } });

  assert.deepEqual(await world.reviewer(), answered('reviewer', 'main', '70 changed lines, over the 60 of the light path'));
});

test('TC-review-by-code-02 a branch whose own configuration lowers its review is judged by the one on origin/main', async () => {
  world = await reviewWorld({ files: { 'kit/gate/a.mjs': 'one' } });
  const { roles } = JSON.parse(world.configFile(world.root, {})['autopilot.config.json']);
  world.change(world.configFile(world.worktree, { securityPaths: [], roles: { ...roles, core: { ...roles.core, review: 'lead' } } }));

  assert.deepEqual(await world.reviewer(), answered('reviewer', 'strong', 'kit/gate/a.mjs is a security path (the gates)'));
});

test('TC-review-by-code-02 a file moved out of a security path counts by its old name', async () => {
  world = await reviewWorld({ mainFiles: { 'kit/gate/a.mjs': lines(5) }, files: { 'kit/gate/a.mjs': null, 'docs/a.mjs': lines(5) } });

  assert.deepEqual(await world.reviewer(), answered('reviewer', 'strong', 'kit/gate/a.mjs is a security path (the gates)'));
});

function commitBinary(path) {
  mkdirSync(join(world.worktree, 'docs'), { recursive: true });
  writeFileSync(join(world.worktree, path), Buffer.from([0x89, 0x00, 0x01, 0x02]));
  return world.change({});
}

test('TC-review-by-code-02 a binary file goes to the reviewer', async () => {
  world = await reviewWorld({ files: { [NEW_DOC]: 'one' } });
  commitBinary('docs/a.png');

  assert.deepEqual(await world.reviewer(), answered('reviewer', 'main', 'docs/a.png is a binary file, whose lines cannot be counted'));
});

const UI = { ux: { paths: ['docs/ui/'] }, files: { 'docs/ui/a.css': 'one' } };

test('TC-review-by-code-02 a UI path goes to the reviewer in a team without testers, and to the Lead in one with them', async () => {
  world = await reviewWorld(UI);
  assert.deepEqual(await world.reviewer(), answered('reviewer', 'main', 'docs/ui/a.css is a UI path and the team has no testers'));
  await world.close();

  world = await reviewWorld({ ...UI, testers: ['desktop'] });
  assert.deepEqual(await world.reviewer(), answered('lead', null, LEAD_REASON(1)));
});

test('TC-review-by-code-02 a configuration on origin/main that is not JSON gives the reviewer on strong', async () => {
  world = await reviewWorld({ files: { [NEW_DOC]: 'one' } });
  world.moveMain({ 'autopilot.config.json': '{ not JSON' });

  assert.deepEqual(await world.reviewer(), answered('reviewer', 'strong', 'autopilot.config.json on origin/main cannot be read'));
});

const role = (folders, review) => ({ folders, description: 'A role', review });

const STRICT = [
  { name: 'a security path in another letter case', config: { securityPaths: [{ name: 'the doors', paths: ['DOCS/Gate/'] }] }, files: { 'docs/gate/a.md': 'one' }, by: 'reviewer', tier: 'strong', reason: 'docs/gate/a.md is a security path (the doors)' },
  { name: 'a path Windows may read as another one', files: { 'docs/gate~1.md': 'one' }, by: 'reviewer', tier: 'strong', reason: 'docs/gate~1.md is a security path (a path not in the plain form git prints)' },
  { name: 'the folder of a role in another letter case', config: { roles: { docs: role(['docs/'], 'lead'), api: role(['Docs/API/'], 'reviewer') } }, files: { 'docs/api/a.md': 'one' }, by: 'reviewer', tier: 'main', reason: 'docs/api/a.md belongs to the role api, whose review is reviewer' },
  { name: 'a UI path in another letter case', config: { ux: { paths: ['Docs/**/*.CSS'] } }, files: { 'docs/ui/a.css': 'one' }, by: 'reviewer', tier: 'main', reason: 'docs/ui/a.css is a UI path and the team has no testers' },
];

for (const { name, config, files, by, tier, reason } of STRICT) {
  test(`reviewer gives ${name} to the reviewer on ${tier}`, async () => {
    world = await reviewWorld({ config, files });

    assert.deepEqual(await world.reviewer(), answered(by, tier, reason));
  });
}

test('the role with the longest folder decides, however its folder is written', async () => {
  world = await reviewWorld({ config: { roles: { all: role(['./'], 'reviewer'), docs: role(['docs/'], 'lead'), api: role(['./docs/api'], 'reviewer') } }, files: { [NEW_DOC]: 'one' } });
  assert.deepEqual(await world.reviewer(), answered('lead', null, LEAD_REASON(1)));

  world.change({ 'docs/api/a.md': 'one' });
  assert.deepEqual(await world.reviewer(), answered('reviewer', 'main', 'docs/api/a.md belongs to the role api, whose review is reviewer'));

  world.change({ 'docs/api/a.md': null, 'README.md': 'one' });
  assert.deepEqual(await world.reviewer(), answered('reviewer', 'main', 'README.md belongs to the role all, whose review is reviewer'));
});

test('reviewer refuses a call it cannot answer, naming why', async () => {
  world = await reviewWorld();

  assert.deepEqual(await world.call('reviewer'), { ok: false, reason: 'Usage: reviewer <issue>' });
  assert.deepEqual(await world.call('reviewer', ISSUE, 'now'), { ok: false, reason: 'Usage: reviewer <issue>' });
  assert.deepEqual(await world.reviewer(77), { ok: false, reason: 'Issue 77 has no begin event in the run journals: begin it first.' });

  writeFileSync(join(world.worktree, DOC), 'not committed\n');
  assert.match((await world.reviewer()).reason, /has uncommitted changes/);

  gitIn(world.root, 'remote', 'set-url', 'origin', join(world.base, 'gone.git'));
  assert.match((await world.reviewer()).reason, /^origin could not be fetched, so who reviews the change cannot be told: /);
});
