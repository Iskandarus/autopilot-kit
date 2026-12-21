import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { sandboxConfig } from '../../config/support.mjs';
import { MANIFEST_V1, TEAM_RECORD, commitAll, kit, kitSource, lockOf, porcelain, read, sampleProject, sha256, snapshot, tagCrafted } from '../support.mjs';

const KIT_AGENT = '.claude/agents/autopilot-read-only.md';
const OTHER_AGENT = '.claude/agents/reviewer.md';
const AGENT_V1 = '---\nname: autopilot-read-only\n---\n\nRead only.\n';
const AGENT_V2 = '---\nname: autopilot-read-only\n---\n\nRead only, second.\n';

const manifest = (...files) => ({ path: 'autopilot-kit.json', text: JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, ...files] }) });

const source = kitSource();
tagCrafted(source.bare, 'v20', [manifest(KIT_AGENT), { path: KIT_AGENT, text: AGENT_V1 }]);
tagCrafted(source.bare, 'v21', [manifest(KIT_AGENT), { path: KIT_AGENT, text: AGENT_V2 }]);
tagCrafted(source.bare, 'v22', [manifest('.claude/agents/'), { path: KIT_AGENT, text: AGENT_V1 }, { path: OTHER_AGENT, text: '# Kit reviewer\n' }]);

function installedAt(ref) {
  const root = sampleProject();
  const install = kit(root, 'install', '--from', source.url, '--ref', ref);
  assert.equal(install.code, 0, install.stderr);
  commitAll(root, `install the kit at ${ref}`);
  return root;
}

test('an install writes the kit read-only agent beside the project agents and locks it like any kit file', () => {
  const root = installedAt('v20');

  assert.equal(read(root, KIT_AGENT), AGENT_V1);
  assert.equal(lockOf(root).files[KIT_AGENT], sha256(AGENT_V1));
  assert.equal(read(root, '.claude/agents/backend.md'), '# Backend\n');
});

test('an update adds the kit read-only agent, and a later one changes it', () => {
  const root = installedAt('v1');

  const added = kit(root, 'update', '--ref', 'v20');
  assert.equal(added.code, 0, added.stderr);
  assert.equal(read(root, KIT_AGENT), AGENT_V1);
  commitAll(root, 'update the kit to v20');

  const changed = kit(root, 'update', '--ref', 'v21');
  assert.equal(changed.code, 0, changed.stderr);
  assert.equal(read(root, KIT_AGENT), AGENT_V2);
  assert.equal(lockOf(root).files[KIT_AGENT], sha256(AGENT_V2));
});

for (const mode of ['install', 'update']) {
  test(`an ${mode} of a tag that ships another agent file beside the kit's own is refused naming that file alone`, () => {
    const root = mode === 'install' ? sampleProject() : installedAt('v1');
    const files = snapshot(root);
    const status = porcelain(root);
    const temp = readdirSync(TEMP).sort();

    const result = kit(root, mode, ...(mode === 'install' ? ['--from', source.url] : []), '--ref', 'v22');

    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stderr, new RegExp(`${mode} refused, nothing changed`));
    assert.ok(result.stderr.includes(`- the kit ships ${OTHER_AGENT}, which the project owns`), result.stderr);
    assert.ok(!result.stderr.includes(KIT_AGENT), result.stderr);
    assert.deepEqual(snapshot(root), files);
    assert.deepEqual(porcelain(root), status);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);
  });
}

const OWNED_BY_PROJECT = {
  'its configuration': { 'autopilot.config.json': `${JSON.stringify({ ...sandboxConfig(), worktrees: { folder: '../sandbox-wt', copy: [KIT_AGENT] } }, null, 2)}\n` },
  'its team record': { [KIT_AGENT]: AGENT_V1, [TEAM_RECORD]: `${JSON.stringify({ creator: 'a'.repeat(40), spec: { spec: 1 }, files: { [KIT_AGENT]: sha256(AGENT_V1) } }, null, 2)}\n` },
};

for (const [owner, files] of Object.entries(OWNED_BY_PROJECT)) {
  test(`an install of the kit read-only agent is refused when the project names that file in ${owner}`, () => {
    const root = sampleProject(files);
    const before = snapshot(root);

    const result = kit(root, 'install', '--from', source.url, '--ref', 'v20');

    assert.equal(result.code, 1, result.stdout);
    assert.ok(result.stderr.includes(`- the kit ships ${KIT_AGENT}, which the project owns`), result.stderr);
    assert.deepEqual(snapshot(root), before);
  });
}
