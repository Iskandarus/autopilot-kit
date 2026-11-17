import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { ensureBoard } from '../../../parallel/fields/board.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const KIT_CONFIG = JSON.parse(readFileSync(new URL('../../../../../autopilot.config.json', import.meta.url), 'utf8'));

function withoutTesters() {
  const { testers, ...raw } = KIT_CONFIG;
  const agents = Object.fromEntries(Object.entries(raw.agents).filter(([name]) => !name.startsWith('qa-')));
  return validConfig({ ...raw, agents });
}

afterEach(() => useConfig(null));

test('TC-creator-setup-03 ensureBoard leaves Test on out for a project without testers', () => {
  useConfig(withoutTesters());
  const github = fakeGitHub({ testOnField: false });

  const { warnings } = ensureBoard(mainFolder().root);

  assert.equal(github.testOnField, false);
  assert.deepEqual(warnings.filter((warning) => warning.includes('Test on')), []);
});

test('TC-creator-setup-03 ensureBoard adds Test on for a project with testers', () => {
  useConfig(validConfig(KIT_CONFIG));
  const github = fakeGitHub({ testOnField: false });

  ensureBoard(mainFolder().root);

  assert.equal(github.testOnField, true);
  assert.deepEqual(github.options.testOn, ['Desktop', 'Mobile', 'Both']);
});
