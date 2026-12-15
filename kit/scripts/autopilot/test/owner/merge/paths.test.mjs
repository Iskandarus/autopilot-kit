import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../../../config/load.mjs';
import { FLOOR, NOT_PLAIN, OWN_PATHS, ownerPaths, ownerPathsChanged } from '../../../owner/merge/paths.mjs';

const SECTION_FIVE = ['autopilot-kit.json', 'kit/scripts/autopilot/config/', 'kit/scripts/autopilot/baseline.mjs', 'kit/scripts/autopilot/red-main/', 'kit/.claude/', 'kit/.github/', 'kit/docs/workflow/test-cases.md', 'docs/workflow/test-cases.md'];

const REPOSITORY_ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', '..');

const own = loadConfig(REPOSITORY_ROOT);
const match = ownerPaths({ ...own, autoMerge: { ...own.autoMerge, ownerPaths: SECTION_FIVE } }, ['scripts/autopilot/skill.mjs']);

const SERVICE_CLIENT = own.securityPaths.find(({ paths }) => paths.includes('kit/scripts/autopilot/service/')).name;
const KIT_HOOKS = own.securityPaths.find(({ paths }) => paths.includes('kit/.githooks/')).name;

test('TC-auto-merge-setting-04 this repository\'s owner paths come from the floor, the kit lock, the hooks folder, securityPaths and ownerPaths, each with its group named', () => {
  const expected = {
    'autopilot.config.json': { group: FLOOR, entry: 'autopilot.config.json' },
    '.claude/agents/reviewer.md': { group: FLOOR, entry: '.claude/' },
    'CLAUDE.md': { group: FLOOR, entry: 'CLAUDE.md' },
    '.mcp.json': { group: FLOOR, entry: '.mcp.json' },
    '.gitignore': { group: FLOOR, entry: '.gitignore' },
    '.githooks/pre-push': { group: FLOOR, entry: '.githooks/' },
    'autopilot-kit.lock.json': { group: FLOOR, entry: 'autopilot-kit.lock.json' },
    'scripts/autopilot/skill.mjs': { group: FLOOR, entry: 'autopilot-kit.lock.json' },
    'kit/scripts/autopilot/service/api.mjs': { group: SERVICE_CLIENT, entry: 'kit/scripts/autopilot/service/' },
    'autopilot-kit.json': { group: OWN_PATHS, entry: 'autopilot-kit.json' },
  };
  assert.equal(SERVICE_CLIENT, 'the service client of the kit');
  for (const [path, named] of Object.entries(expected)) assert.deepEqual(match(path), named, path);
});

test('TC-auto-merge-setting-04 docs/ops/releases.md and kit/scripts/autopilot/milestones/step.mjs are not owner paths', () => {
  assert.equal(match('docs/ops/releases.md'), null);
  assert.equal(match('kit/scripts/autopilot/milestones/step.mjs'), null);
  assert.deepEqual(ownerPathsChanged(match, ['docs/ops/releases.md', 'kit/scripts/autopilot/milestones/step.mjs']), []);
});

test('TC-auto-merge-setting-05 a folder entry is a prefix of whole folders and a plain entry an exact path', () => {
  assert.equal(match('kit/scripts/autopilot/service-notes.md'), null);
  assert.equal(match('.claudeignore'), null);
  assert.equal(match('kit/docs/CLAUDE.md'), null);
});

test('TC-auto-merge-setting-05 a rename from kit/.githooks/pre-push to docs/x is an owner path by its old name', () => {
  assert.equal(match('docs/x'), null);
  assert.deepEqual(ownerPathsChanged(match, [{ from: 'kit/.githooks/pre-push', path: 'docs/x' }]), [{ path: 'kit/.githooks/pre-push', group: KIT_HOOKS, entry: 'kit/.githooks/' }]);
});

test('a path in another letter case is the same owner path, as Windows reads it', () => {
  assert.deepEqual(match('.Claude/settings.json'), { group: FLOOR, entry: '.claude/' });
  assert.deepEqual(match('Kit/Scripts/Autopilot/Service/API.mjs'), { group: SERVICE_CLIENT, entry: 'kit/scripts/autopilot/service/' });
});

test('without hooksPath the kit\'s hooks folder is on the floor, and a hooks folder at the root makes every path an owner path', () => {
  const bare = { securityPaths: [], hooksPath: null, autoMerge: { ownerPaths: [] } };
  assert.deepEqual(ownerPaths(bare)('.githooks/commit-msg'), { group: FLOOR, entry: '.githooks/' });
  assert.equal(ownerPaths(bare)('docs/x.md'), null);
  assert.equal(ownerPaths({ ...bare, hooksPath: '.' })('docs/x.md').group, FLOOR);
});

test('a path not in the plain form git prints is an owner path of the floor', () => {
  assert.equal(match('docs/\u0424\u0430\u0439\u043b.md'), null);
  const spellings = ['./CLAUDE.md', '/CLAUDE.md', 'docs/../CLAUDE.md', '.claude\\settings.json', 'CLAUDE.md ', ' docs/x.md', '"\\320\\244.md"', '', 'docs//x.md', 'docs/./x.md', 'docs/x.md/', 'CLAUDE.md.', 'docs/x\n.md', undefined];
  for (const path of spellings) assert.deepEqual(match(path), { group: FLOOR, entry: NOT_PLAIN }, JSON.stringify(path));
  assert.deepEqual(ownerPathsChanged(match, [{ from: './CLAUDE.md', path: 'docs/x' }, { path: '' }]), [{ path: './CLAUDE.md', group: FLOOR, entry: NOT_PLAIN }, { path: '', group: FLOOR, entry: NOT_PLAIN }]);
});

test('a hooks folder or an entry the matcher cannot parse makes every path an owner path, and never throws', () => {
  const bare = { securityPaths: [], hooksPath: null, autoMerge: { ownerPaths: [] } };
  assert.equal(ownerPaths({ ...bare, hooksPath: 'hooks/*' })('docs/x.md').group, FLOOR);
  assert.equal(ownerPaths({ ...bare, hooksPath: 'hooks/../..' })('docs/x.md').group, FLOOR);
  assert.deepEqual(ownerPaths({ ...bare, autoMerge: { ownerPaths: ['notes/*'] } })('docs/x.md'), { group: OWN_PATHS, entry: 'notes/*' });
  assert.deepEqual(ownerPaths({ ...bare, hooksPath: './tools/./hooks/' })('tools/hooks/pre-push'), { group: FLOOR, entry: 'tools/hooks/' });
});

test('a segment with "~" and a digit, a second NTFS spelling of a name, is not plain, and other names with "~" stay plain', () => {
  for (const path of ['CLAUDE~1/settings.json', '.claude/AGENTS~2/reviewer.md', 'docs/PROGRA~1.MD']) assert.deepEqual(match(path), { group: FLOOR, entry: NOT_PLAIN }, path);
  for (const path of ['docs/x.md~', 'notes~/x.md', 'docs/a~b.md', 'docs/release-1.md']) assert.equal(match(path), null, path);
});

test('an entry with a "." or empty segment matches as its plain form, and one still not plain makes every path an owner path', () => {
  const bare = { securityPaths: [], hooksPath: null, autoMerge: { ownerPaths: [] } };
  const own = (entry) => ownerPaths({ ...bare, autoMerge: { ownerPaths: [entry] } });
  assert.deepEqual(own('./notes/')('notes/a.md'), { group: OWN_PATHS, entry: './notes/' });
  assert.equal(own('./notes/')('docs/a.md'), null);
  assert.deepEqual(ownerPaths({ ...bare, securityPaths: [{ name: 'svc', paths: ['kit//svc/'] }] })('kit/svc/api.mjs'), { group: 'svc', entry: 'kit//svc/' });
  assert.deepEqual(own('docs/./x.md')('docs/x.md'), { group: OWN_PATHS, entry: 'docs/./x.md' });
  for (const entry of ['notes/ ', ' notes/', 'notes./', 'CLAUDE~1/', 'a\\b/', './']) assert.deepEqual(own(entry)('docs/x.md'), { group: OWN_PATHS, entry }, JSON.stringify(entry));
});

test('a folder entry also matches the folder\'s own name, a file or a link in its place', () => {
  assert.deepEqual(match('.github'), { group: FLOOR, entry: '.github/' });
  assert.deepEqual(match('.Claude'), { group: FLOOR, entry: '.claude/' });
  assert.deepEqual(match('kit/scripts/autopilot/service'), { group: SERVICE_CLIENT, entry: 'kit/scripts/autopilot/service/' });
  for (const path of ['.githubx', 'kit/scripts/autopilot/servic', 'docs/.github', 'CLAUDE.md.bak']) assert.equal(match(path), null, path);
});
