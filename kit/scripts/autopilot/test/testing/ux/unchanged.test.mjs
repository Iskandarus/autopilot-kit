import { ISSUE, SKILL_FILE, UI_FILE, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DOC, docChange } from '../../owner/merge/step/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const PROJECTS = [
  { name: 'without the section, a UI change', options: { ux: null, files: { [UI_FILE]: 'home' } } },
  { name: 'with the section, a change outside the UI paths', options: { files: { [DOC]: docChange() } } },
  { name: 'with the section and no SKILL.md in the commit, a change outside the UI paths', options: { files: { [DOC]: docChange(), [SKILL_FILE]: null } } },
];

const assertNoTrace = () => {
  assert.deepEqual(world.events('qa').map((event) => Object.keys(event).sort()), [['event', 'group', 'head', 'issue', 'left', 'patchId', 'result', 'ts']]);
  assert.equal(world.hasFolder(), false);
};

for (const { name, options } of PROJECTS) {
  test(`TC-ux-report-gate-05 ${name} goes through test-done, verdict and ready with no report as before`, async () => {
    world = await uxWorld({ testers: ['desktop'], ...options });
    world.inTest('desktop');

    const done = await world.done('desktop', 'pass');
    const verdict = await world.verdict('pass');
    const ready = await world.ready();

    assert.deepEqual(done, { ok: true, issue: ISSUE, group: 'desktop', result: 'pass', status: 'review', testOn: null, agent: 'core', next: 'ready' });
    assert.deepEqual(Object.keys(verdict), ['ok', 'head', 'patch']);
    assert.equal(verdict.ok, true);
    assert.equal(ready.ok, true, ready.reason);
    assert.equal('ux' in ready, false);
    assert.deepEqual(world.summaries(), ['Adds x.']);
    assertNoTrace();
  });

  test(`TC-ux-report-gate-05 ${name} goes through ready --solo with no report as before`, async () => {
    world = await uxWorld({ testers: ['desktop'], ...options });
    world.inTest('desktop');
    await world.done('desktop', 'pass');

    const ready = await world.solo();

    assert.equal(ready.ok, true, ready.reason);
    assert.deepEqual(Object.keys(ready).filter((key) => !['ok', 'url', 'row'].includes(key)), []);
    assertNoTrace();
  });
}
