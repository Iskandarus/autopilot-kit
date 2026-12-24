import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../config/load.mjs';
import { sandboxConfig, writeConfig } from './support.mjs';

const full = () => {
  const raw = sandboxConfig();
  raw.roles.backend = { ...raw.roles.backend, model: 'opus', review: 'reviewer' };
  raw.roles.docs = { ...raw.roles.docs, model: 'haiku', review: 'lead' };
  raw.agents = { 'qa-web': 'Tests in a browser' };
  raw.testers = { web: { agent: 'qa-web', description: 'Browser' } };
  raw.securityPaths = [{ name: 'auth', paths: ['api/auth/', '**/*_secret.go'] }];
  raw.secretFiles = ['api/.env'];
  return raw;
};

const loaded = (raw) => {
  const { root } = mainFolder();
  writeConfig(root, raw);
  return loadConfig(root);
};

const changed = (change) => {
  const raw = full();
  change(raw);
  return raw;
};

const refusal = (raw) => {
  try {
    loaded(raw);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.message;
  }
  return assert.fail('the configuration loaded');
};

test('TC-kit-skill-reads-config-01 the roles, the testers, the security paths and the secret files load with exactly the values written, in order', () => {
  const config = loaded(full());

  assert.deepEqual(config.roles.backend, { folders: ['api/'], description: 'Works in api/ on the service', model: 'opus', review: 'reviewer' });
  assert.deepEqual(config.roles.docs, { folders: ['docs/'], description: 'Works on the docs', model: 'haiku', review: 'lead' });
  assert.deepEqual(Object.keys(config.roles), ['backend', 'docs']);
  assert.deepEqual(config.testers, { web: { agent: 'qa-web', description: 'Browser' } });
  assert.deepEqual(config.securityPaths, [{ name: 'auth', paths: ['api/auth/', '**/*_secret.go'] }]);
  assert.deepEqual(config.secretFiles, ['api/.env']);
});

const REFUSED = [
  ['a model that is not haiku, sonnet or opus', changed((raw) => { raw.roles.backend.model = 'gpt'; }), 'roles.backend.model must be haiku, sonnet or opus', 'gpt'],
  ['a review that is not lead or reviewer', changed((raw) => { raw.roles.backend.review = 'none'; }), 'roles.backend.review must be lead or reviewer', 'none'],
  ['a tester whose agent is not in agents', changed((raw) => { raw.testers.web.agent = 'qa-none'; }), 'testers.web.agent is not in agents', 'qa-none'],
  [
    'two groups with one agent',
    changed((raw) => { raw.agents['qa-app'] = 'Tests the app'; raw.testers = { desktop: { agent: 'qa-app', description: 'Desktop' }, mobile: { agent: 'qa-app', description: 'Mobile' } }; }),
    'testers.mobile.agent repeats an agent of testers.desktop',
  ],
  ['a group named like a role', changed((raw) => { raw.testers.docs = raw.testers.web; delete raw.testers.web; }), 'testers.docs is also a role'],
  ['a security path with no paths', changed((raw) => { raw.securityPaths = [{ name: 'a', paths: [] }]; }), 'securityPaths[0].paths must be a list that is not empty'],
  ['a security path that leaves the project', changed((raw) => { raw.securityPaths[0].paths = ['../x']; }), 'securityPaths[0].paths[0] is not a path, a folder/ or folder/**/*suffix', '../x'],
  ['a security path that matches every file', changed((raw) => { raw.securityPaths[0].paths = ['**/*']; }), 'securityPaths[0].paths[0] is not a path, a folder/ or folder/**/*suffix'],
  ['a secret file outside the project', changed((raw) => { raw.secretFiles = ['/etc/x']; }), 'secretFiles[0] must be a folder inside the project', '/etc/x'],
  ['a token key on a security path', changed((raw) => { raw.securityPaths[0].token = 'k-literal-7a1d'; }), 'securityPaths[0].token holds a secret: name its environment variable instead', 'k-literal-7a1d'],
];

for (const [name, raw, line, value] of REFUSED) {
  test(`TC-kit-skill-reads-config-02 ${name} is refused with its field named`, () => {
    const message = refusal(raw);
    assert.equal(message, `autopilot.config.json: ${line}.`);
    if (value) assert.ok(!message.includes(value), message);
  });
}

test('TC-kit-skill-reads-config-03 a configuration with none of the new fields gives every role sonnet and reviewer and no testers, security paths or secret files', () => {
  const config = loaded(sandboxConfig());

  for (const role of Object.values(config.roles)) assert.deepEqual([role.model, role.review], ['sonnet', 'reviewer']);
  assert.deepEqual(config.testers, {});
  assert.deepEqual(config.securityPaths, []);
  assert.deepEqual(config.secretFiles, []);
});

for (const entry of ['.', './', './.', './/']) {
  test(`TC-secret-pattern-folders-05 the secretFiles entry "${entry}" is refused with its field and index named`, () => {
    const message = refusal(changed((raw) => { raw.secretFiles = ['api/.env', entry]; }));
    assert.equal(message, 'autopilot.config.json: secretFiles[1] names no file or folder.');
  });
}

test('TC-secret-pattern-folders-05 an entry with a "." segment beside a name loads', () => {
  const config = loaded(changed((raw) => { raw.secretFiles = ['./.env', 'keys/.']; }));
  assert.deepEqual(config.secretFiles, ['./.env', 'keys/.']);
});
