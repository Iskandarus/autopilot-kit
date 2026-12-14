import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { fakeAws, git, runStep } from '../support.mjs';
import { CHECK, twoFolders, uploaded, useRemote } from './support.mjs';

const KEYS = ['ok', 'result', 'check', 'commit', 'exitCode', 'log', 'capacity', 'seconds'];
const ONLY_MAIN = 'refs/worktree/only-main';

let putBack = null;

beforeEach(() => {
  putBack = useRemote();
});

afterEach(() => putBack());

/** Starts the check in `startedIn`, with `name` unless it is null, and answers the run beside the fake `aws`. */
async function startedWith(name, { root, startedIn }) {
  const clock = fakeClock();
  const fake = fakeAws({ clock });
  return { fake, ...await runStep(name === null ? [CHECK] : [CHECK, name], { root, startedIn, clock }) };
}

for (const [shown, name] of [['HEAD', 'HEAD'], ['no name', null], ['its branch', 'core/x']]) {
  test(`TC-remote-commit-here-01 a check started in a worktree with ${shown} tests the commit of that worktree`, async () => {
    const { root, worktree, w, commonDir } = twoFolders();
    const { fake, code, json } = await startedWith(name, { root, startedIn: worktree });
    assert.equal(uploaded(fake).get('api/app.py'), 'W');
    assert.deepEqual([code, json.result, json.commit], [0, 'pass', w]);
    assert.match(w, /^[0-9a-f]{40}$/);
    assert.deepEqual(Object.keys(json), KEYS);
    assert.equal(dirname(json.log), join(commonDir, 'autopilot', 'logs'));
    assert.match(basename(json.log), new RegExp(`^remote-pytest-q-${w.slice(0, 7)}-[0-9a-f]{8}\\.log$`));
  });
}

const AS_BEFORE = [
  ['HEAD in the main folder', () => 'HEAD', 'root', 'b', 'B'],
  ['no name in the main folder', () => null, 'root', 'b', 'B'],
  ['the full hash of B in the worktree', ({ b }) => b, 'worktree', 'b', 'B'],
  ['the full hash of W in the main folder', ({ w }) => w, 'root', 'w', 'W'],
];

for (const [shown, nameIn, folder, commit, text] of AS_BEFORE) {
  test(`TC-remote-commit-here-03 ${shown} tests ${text}`, async () => {
    const folders = twoFolders();
    const { fake, json } = await startedWith(nameIn(folders), { root: folders.root, startedIn: folders[folder] });
    assert.equal(uploaded(fake).get('api/app.py'), text);
    assert.deepEqual([json.result, json.commit], ['pass', folders[commit]]);
  });
}

for (const name of [ONLY_MAIN, 'no-such-branch']) {
  test(`TC-remote-commit-here-04 ${name}, which means nothing in the worktree, is refused there before any call of the cloud`, async () => {
    const { root, worktree } = twoFolders();
    git(root, 'update-ref', ONLY_MAIN, 'HEAD');
    const { fake, code, json } = await startedWith(name, { root, startedIn: worktree });
    assert.equal(code, 1);
    assert.deepEqual([json.result, json.reason, json.commit], ['refused', `There is no commit ${name} in this repository.`, null]);
    assert.equal('notTested' in json, false);
    assert.deepEqual(fake.calls, []);
  });
}

test(`TC-remote-commit-here-04 ${ONLY_MAIN} of the main folder passes there with B`, async () => {
  const { root, b } = twoFolders();
  git(root, 'update-ref', ONLY_MAIN, 'HEAD');
  const { fake, code, json } = await startedWith(ONLY_MAIN, { root, startedIn: root });
  assert.deepEqual([code, json.result, json.commit], [0, 'pass', b]);
  assert.equal(uploaded(fake).get('api/app.py'), 'B');
});
