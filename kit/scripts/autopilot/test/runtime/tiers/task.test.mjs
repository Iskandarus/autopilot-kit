import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taskTier } from '../../../runtime/tiers.mjs';

const body = ({ tier, model }) => [
  '## Goal\n\nA thing.',
  ...(tier === undefined ? [] : [`## Suggested tier\n\n${tier}`]),
  ...(model === undefined ? [] : [`## Suggested model\n\n${model}`]),
].join('\n\n');

const SECURITY = [{ name: 'sign-in', paths: ['api/auth/'] }];

const asked = (issue, { role, files = [] } = {}) => taskTier({ body: body(issue), role, files, securityPaths: SECURITY });

test('TC-role-tier-03 with no written tier the Suggested tier wins, then the Suggested model, then main', () => {
  assert.equal(asked({ tier: '**light** (confidence: High). Small.', model: '**Opus** (confidence: Low).' }), 'light');
  assert.equal(asked({ model: '**Haiku** (confidence: High): small.' }), 'light');
  assert.equal(asked({ model: '**Sonnet**' }), 'main');
  assert.equal(asked({ model: 'Opus' }), 'strong');
  assert.equal(asked({}), 'main');
  assert.equal(asked({}, { role: { model: 'haiku' } }), 'main');
  assert.equal(asked({}, { role: { tier: 'strong' } }), 'strong');
});

test('TC-role-tier-04 the role tier is a floor and a file on a security path makes the task strong', () => {
  assert.equal(asked({ tier: 'light' }, { role: { tier: 'main' } }), 'main');
  assert.equal(asked({ tier: 'strong' }, { role: { tier: 'light' } }), 'strong');
  assert.equal(asked({ tier: 'light' }, { role: { tier: 'strong' } }), 'strong');
  assert.equal(asked({ tier: 'light' }), 'light');
  assert.equal(asked({ tier: 'light' }, { files: ['api/auth/token.go'] }), 'strong');
  assert.equal(asked({ tier: 'light' }, { files: ['api/users.go'] }), 'light');
});

test('TC-role-tier-05 a suggestion that cannot be read counts as absent', () => {
  for (const tier of ['**<light|main|strong>** (confidence: <High|Medium|Low>). <One-line reason.>', '**Fable**', '']) {
    assert.equal(asked({ tier }), 'main', JSON.stringify(tier));
  }
  for (const model of ['**<Haiku|Sonnet|Opus>** (confidence: <High|Medium|Low>). <One-line reason.>', 'Fable', '']) {
    assert.equal(asked({ model }), 'main', JSON.stringify(model));
  }
  assert.equal(asked({ tier: '**<light|main|strong>**', model: '**Opus**' }), 'strong');
});

test('TC-role-tier-05 a body with Windows line ends, or no body, is read', () => {
  assert.equal(taskTier({ body: '## Suggested tier\r\n\r\n**light**\r\n' }), 'light');
  assert.equal(taskTier({ body: null }), 'main');
});

const onPaths = (file, paths = ['api/auth/']) => taskTier({ body: body({ tier: 'light' }), files: [file], securityPaths: [{ name: 'sign-in', paths }] });

test('TC-role-tier-04 a file or folder written another way is still on the security path', () => {
  for (const file of ['api/auth', 'api/auth/', 'api\\auth\\token.go', './api/auth/token.go', 'API/Auth/x', ' api/auth/token.go ', '/api/auth/x', 'api/', 'api', 'api\\', './']) {
    assert.equal(onPaths(file), 'strong', JSON.stringify(file));
  }
  for (const file of ['api/x/../auth/token.go', 'D:\\work\\api\\auth\\token.go', 'API~1/token.go']) {
    assert.equal(onPaths(file), 'strong', JSON.stringify(file));
  }
  assert.equal(onPaths('api/auth', ['API/Auth']), 'strong');
  assert.equal(onPaths('api/db/', ['api/**/*.sql']), 'strong');
  assert.equal(onPaths('api/', ['api/keys.go']), 'strong');
});

test('TC-role-tier-04 a name that only starts like a security path, or another folder, stays outside', () => {
  for (const file of ['api/authx.go', 'api/authx/', 'ap', 'web/', 'api/users.go', '']) {
    assert.equal(onPaths(file), 'light', JSON.stringify(file));
  }
  assert.equal(onPaths('api/auth.go.bak', ['api/auth.go']), 'light');
  assert.equal(onPaths('api/auth.go/', ['api/auth']), 'light');
  assert.equal(onPaths('web/', ['**/*.pem']), 'light');
  assert.equal(taskTier({ files: ['../x', 'D:\\x'] }), 'main');
});
