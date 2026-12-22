import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sandboxConfig, writeFiles } from '../../config/support.mjs';
import { MANIFEST_V1, PROJECT_FILES, TEAM_FILES_V4, TEAM_RECORD, commitAll, kitSource, sampleProject, sha256, tagCrafted } from '../support.mjs';
import { GATES, HEADER, blocked, covered, documentOf, edit, installedProject, linesOf, ownedCause, runUnchanged } from './fixture.mjs';

const source = kitSource();
const AGENT = '.claude/agents/backend.md';
const CONFIG = 'autopilot.config.json';
const COPIED = 'config/local.json';

const manifest = (...files) => ({ path: 'autopilot-kit.json', text: JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, ...files] }) });

tagCrafted(source.bare, 'ships-copied', [manifest(COPIED), { path: COPIED, text: '{ "kit": true }\n' }]);
tagCrafted(source.bare, 'ships-claude', [manifest('Claude.md'), { path: 'Claude.md', text: '# The kit\n' }]);
const SHIPPED_TEXT = { '.mcp.json': '{ "mcpServers": {} }\n', '.gitignore': '.autopilot/\nkit/\n' };
for (const [path, text] of Object.entries(SHIPPED_TEXT)) tagCrafted(source.bare, `ships${path}`, [manifest(path), { path, text }]);
tagCrafted(source.bare, 'ships-same-agent', [manifest('.claude/agents/'), { path: AGENT, text: PROJECT_FILES[AGENT] }]);

const TEAM = { '.claude/settings.json': '{ "permissions": {} }\n', 'docs/workflow/team.md': '# The team of the project\n' };
const RECORD = `${JSON.stringify({ files: Object.fromEntries(Object.entries(TEAM).map(([path, text]) => [path, sha256(text)])) }, null, 2)}\n`;
const withTeam = { ...TEAM, [TEAM_RECORD]: RECORD };
const withConfig = (worktrees) => ({ [CONFIG]: `${JSON.stringify({ ...sandboxConfig(), worktrees: { folder: '../sandbox-wt', ...worktrees } }, null, 2)}\n` });

const examples = [
  { name: 'the configuration and an agent', ref: 'v3', owned: [AGENT, CONFIG] },
  { name: 'two files the team record lists', ref: 'v4', files: withTeam, owned: Object.keys(TEAM_FILES_V4) },
  { name: 'the team record itself', ref: 'v5', files: withTeam, owned: [TEAM_RECORD] },
  { name: 'a file named in worktrees.copy', ref: 'ships-copied', files: { ...withConfig({ copy: [COPIED] }), [COPIED]: '{}\n' }, owned: [COPIED] },
  { name: 'Claude.md over CLAUDE.md', ref: 'ships-claude', owned: ['Claude.md'] },
  { name: "an agent with exactly the project's text", ref: 'ships-same-agent', owned: [AGENT] },
];

for (const { name, ref, files, owned } of examples) {
  test(`TC-update-replaces-allowed-05 a tag that ships a file the project owns refuses an allowed update: ${name}`, () => {
    const root = installedProject(source, files);
    edit(root, GATES);
    commitAll(root, 'edit a kit file');

    const result = runUnchanged(root, ['update', '--ref', ref, '--allow-replace', '--json']);

    assert.equal(result.code, 1);
    const answer = documentOf(result);
    assert.deepEqual(answer.inTheWay, [...owned.map((path) => blocked(path, 'project-owned', 'project-owned')), covered(GATES, 'edited', 'replaced')]);
    assert.equal(answer.canReplace, false);
    assert.deepEqual(linesOf(result.stderr).slice(1), owned.map((path) => `- ${ownedCause(path)}`));
  });
}

test('a locked file the project now owns is not put back at the tag already installed', () => {
  const root = installedProject(source);
  edit(root, GATES);
  writeFiles(root, withConfig({ copy: [GATES] }));
  commitAll(root, 'take a kit file over');

  const result = runUnchanged(root, ['update', '--ref', 'v1', '--allow-replace', '--json']);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'project-owned', 'project-owned')]);
  assert.deepEqual(documentOf(result).reasons, [ownedCause(GATES)]);
});

const PROJECT_TEXT = { '.mcp.json': '{ "mcpServers": { "own": {} } }\n', '.gitignore': '.autopilot/\nlocal/\n' };

for (const [path, text] of Object.entries(PROJECT_TEXT)) {
  test(`TC-update-replaces-shipped-03 a tag that ships ${path} as a kit file refuses an allowed update`, () => {
    const root = installedProject(source, { [path]: text });

    const update = runUnchanged(root, ['update', '--ref', `ships${path}`, '--allow-replace']);

    assert.equal(update.code, 1);
    assert.deepEqual(linesOf(update.stderr), [HEADER, `- ${ownedCause(path)}`]);
  });

  test(`a tag that ships ${path} as a kit file refuses an install`, () => {
    const root = sampleProject({ [path]: text });

    const install = runUnchanged(root, ['install', '--from', source.url, '--ref', `ships${path}`]);

    assert.equal(install.code, 1);
    assert.deepEqual(linesOf(install.stderr).slice(1), [`- ${ownedCause(path)}`]);
  });
}
