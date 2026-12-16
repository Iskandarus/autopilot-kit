import '../../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { OWN_FORM } from './own-config.mjs';
import { CHECK, lines, sandboxTree } from './tree.mjs';

const LOCK = 'autopilot-kit.lock.json';

const check = (files, standing = true) => {
  const tree = sandboxTree(OWN_FORM, { files, standing });
  try {
    const { status, stdout } = spawnSync('node', [CHECK], { cwd: tree.root, encoding: 'utf8' });
    const section = stdout.match(/^== files past 350 lines\n([\s\S]*?)\n\n/m);
    return { status, stdout, length: section && section[1].split('\n') };
  } finally {
    tree.remove();
  }
};

for (const count of [351, 400, 2000]) {
  test(`TC-lock-length-01 a root lock of ${count} lines is not counted by the length rule`, () => {
    const { status, stdout, length } = check({ [LOCK]: lines(count) }, false);
    assert.equal(status, 0);
    assert.deepEqual(length, ['clean']);
    assert.doesNotMatch(stdout, /autopilot-kit\.lock\.json/);
  });
}

test('TC-lock-length-02 a file of 351 lines is still reported beside a long lock and one of 350 passes', () => {
  const { status, length, stdout } = check({ [LOCK]: lines(400) });
  assert.notEqual(status, 0);
  assert.deepEqual(length, ['docs/a.md 351 lines (ceiling 350)']);
  assert.doesNotMatch(stdout, /docs\/edge\.md/);
});

for (const name of ['sub/autopilot-kit.lock.json', 'autopilot-kit.lock.json.bak', 'my-autopilot-kit.lock.json']) {
  test(`TC-lock-length-03 ${name} is held to the length rule`, () => {
    const { status, length } = check({ [LOCK]: lines(400), [name]: lines(351) });
    assert.notEqual(status, 0);
    assert.deepEqual(length, ['docs/a.md 351 lines (ceiling 350)', `${name} 351 lines (ceiling 350)`].sort());
  });
}

test('TC-lock-length-04 a long root lock is still read for non-ASCII characters and task references', () => {
  const content = `${lines(351)}caf\u00e9\nsee ${"#"}${123}\n`;
  const { stdout, length } = check({ [LOCK]: content });
  assert.deepEqual(length, ['docs/a.md 351 lines (ceiling 350)']);
  assert.match(stdout, /^autopilot-kit\.lock\.json:352:4 U\+00E9$/m);
  assert.match(stdout, new RegExp(`^autopilot-kit\\.lock\\.json:353 \\#${123}$`, 'm'));
});
