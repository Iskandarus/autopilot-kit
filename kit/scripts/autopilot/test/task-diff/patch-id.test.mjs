import { TEMP } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { patchIdOf } from '../../parallel/testing/verdicts.mjs';
import { gitIn, makeRepo } from '../clean/support.mjs';
import { settingsIn, withSettings } from './settings.mjs';

const { root } = makeRepo();
const git = (...args) => gitIn(root, ...args);

function commit(content) {
  writeFileSync(join(root, 'spaced.txt'), content);
  git('add', '.');
  git('commit', '-q', '-m', 'Change spaced.txt');
}

commit('one\n\ntwo\n\nthree\n');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
commit('one\n\nchanged\n\nthree\n');

for (const [name, settings] of settingsIn(mkdtempSync(join(TEMP, 'patch-settings-')))) {
  test(`TC-verdict-sees-whitespace-05 the patch id of a change beside empty lines is the same with ${name}`, () => {
    const plain = patchIdOf(root, 'HEAD');
    assert.match(plain, /^[0-9a-f]{40}$/);

    assert.equal(withSettings(git, settings, () => patchIdOf(root, 'HEAD')), plain);
  });
}
