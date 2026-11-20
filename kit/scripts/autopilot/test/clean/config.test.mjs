import { TEMP } from '../support/sandbox.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG_FILE, loadConfig } from '../../config/load.mjs';

const OWN = JSON.parse(readFileSync(new URL('../../../../autopilot.config.json', import.meta.url), 'utf8'));

const loadWith = (clean) => {
  const folder = mkdtempSync(join(TEMP, 'config-'));
  writeFileSync(join(folder, CONFIG_FILE), JSON.stringify({ ...OWN, clean }));
  return () => loadConfig(folder);
};

test('TC-kit-clean-worktrees-01 clean.caches is an optional list of folders inside the project', () => {
  assert.deepEqual(loadWith(undefined)().clean, { caches: [] });
  assert.deepEqual(loadWith({ caches: ['app/.dart_tool/flutter_build'] })().clean, { caches: ['app/.dart_tool/flutter_build'] });
  assert.throws(loadWith({ caches: ['../outside'] }), /clean\.caches\[0\] must be a folder inside the project/);
  assert.throws(loadWith({ caches: 'app' }), /clean\.caches must be a list/);
  assert.throws(loadWith({ cache: [] }), /clean\.cache is not a field/);
});

for (const bad of ['', '.', 'app/.', 'app//build', 'app/', '.git', 'app/.git/hooks', 'app/.github', '/abs/build', 'C:/build', 'app/../x']) {
  test(`TC-kit-clean-worktrees-01 clean.caches refuses the folder ${JSON.stringify(bad)}`, () => {
    assert.throws(loadWith({ caches: [bad] }), /clean\.caches\[0\]/);
  });
}
