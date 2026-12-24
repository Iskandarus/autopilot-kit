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
