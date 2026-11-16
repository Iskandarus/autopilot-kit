import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { loadConfig } from '../../config/load.mjs';
import { agentOptions } from '../../parallel/agent.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { OWN_ROOT, sandboxConfig, writeConfig } from './support.mjs';

const AGENTS = ['flutter', 'supabase', 'ops', 'design', 'docs', 'test-designer', 'fixer', 'qa-desktop', 'qa-mobile', 'qa-both'];
const TOPICS = ['migrations', 'row level security', 'sign-in', 'the app lock', 'secrets', 'the TDLib session', 'the integrity of parts and checksums', "the service's auth and merge"];

let service;

afterEach(() => service.close());

async function printedProject(config) {
  service = await fakeService({ rows: [] });
  fakeGitHub();
  useConfig(config);
  const result = await steps.start({ ...mainFolder(), service: connect({ url: service.url, token: service.token }) });
  return result.project;
}

test('TC-kit-skill-reads-config-03 start under a configuration with none of the new fields prints the roles with their folders and models and no tester, security path or secret file', async () => {
  const { root } = mainFolder();
  writeConfig(root, sandboxConfig());

  const project = await printedProject(loadConfig(root));

  assert.deepEqual(project, {
    roles: { backend: { folders: ['api/'], model: 'sonnet', review: 'reviewer' }, docs: { folders: ['docs/'], model: 'sonnet', review: 'reviewer' } },
    testers: {},
    securityPaths: [],
    secretFiles: [],
  });
});

test('TC-kit-skill-reads-config-06 this project\'s configuration loads with its five roles, two testers, ten agent options and its secret file', async () => {
  const config = loadConfig(OWN_ROOT);

  assert.deepEqual(Object.fromEntries(Object.entries(config.roles).map(([name, role]) => [name, [role.folders, role.review]])), {
    flutter: [['app/'], 'reviewer'],
    supabase: [['supabase/'], 'reviewer'],
    ops: [['scripts/', 'ops/', '.githooks/'], 'lead'],
    design: [['docs/design/'], 'lead'],
    docs: [['docs/'], 'lead'],
  });
  assert.deepEqual(Object.fromEntries(Object.entries(config.testers).map(([group, { agent }]) => [group, agent])), { desktop: 'qa-desktop', mobile: 'qa-mobile' });
  useConfig(config);
  assert.deepEqual(agentOptions(), AGENTS);
  assert.deepEqual(config.secretFiles, ['app/dart_defines.json']);
});

test('TC-kit-skill-reads-config-06 this project\'s security paths cover the eight topics and start prints them in the project block', async () => {
  const project = await printedProject(loadConfig(OWN_ROOT));

  assert.deepEqual(project.securityPaths.map(({ name }) => name), TOPICS);
  const paths = project.securityPaths.flatMap((entry) => entry.paths);
  assert.ok(paths.includes('supabase/migrations/') && paths.includes('supabase/rollback/'));
  assert.deepEqual(Object.keys(project.roles), ['flutter', 'supabase', 'ops', 'design', 'docs']);
  assert.deepEqual(project.testers.mobile, { agent: 'qa-mobile', description: 'Tests on the Android emulator' });
  assert.deepEqual(project.secretFiles, ['app/dart_defines.json']);
});
