import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const services = [];
const previous = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  if (previous.length > 0) useConfig(previous.pop());
});

const LIST = 'gh api --method GET repos/{owner}/{repo}/milestones -F state=open -F per_page=100 -F page=1';
const REFUSAL = 'gh: API rate limit exceeded (HTTP 403)\nsecond line';
const milestone = (fields = {}) => ({ number: 1, title: 'v13', state: 'open', open_issues: 0, closed_issues: 3, ...fields });

async function arrange({ milestones = [], release, refuse = false } = {}) {
  const service = await fakeService();
  services.push(service);
  const github = fakeGitHub({ journal: [] });
  github.milestones = milestones;
  if (refuse) github.restFailures[LIST] = Array(10).fill(REFUSAL);
  if (release) previous.push(useConfig({ ...config(), release: { ...config().release, ...release } }));
  return { github, context: { ...mainFolder(), service: service.client() } };
}

const stateFile = ({ stateDir }) => join(stateDir, 'release-ready.json');
const without = ({ releaseReady, releaseReadyNotRead, ...rest }) => rest;
const stable = ({ journal, events, ...rest }) => rest;

test('TC-release-planned-after-tag-01 start names a milestone whose issues are all closed, with its ask and way', async () => {
  const none = (await steps.start((await arrange()).context)).ok;
  const { context } = await arrange({ milestones: [milestone()] });

  const result = await steps.start(context);

  assert.deepEqual(result.releaseReady, [{ number: 1, title: 'v13', url: 'https://github.com/owner/repo/milestone/1', issues: 3, ask: true, way: null }]);
  assert.equal(result.ok, none);
});

test('TC-release-planned-after-tag-01 the entry holds the release section of the configuration', async () => {
  const { context } = await arrange({ milestones: [milestone()], release: { askBeforeRelease: false, way: 'skill release' } });

  const result = await steps.start(context);

  assert.deepEqual(result.releaseReady.map(({ ask, way }) => ({ ask, way })), [{ ask: false, way: 'skill release' }]);
});

const NOT_NAMED = [
  ['one open and two closed issues', [milestone({ open_issues: 1, closed_issues: 2 })]],
  ['no issue at all', [milestone({ closed_issues: 0 })]],
  ['a closed milestone with three closed issues', [milestone({ state: 'closed', open_issues: 0, closed_issues: 3 })]],
  ['no milestone', []],
];

for (const [name, milestones] of NOT_NAMED) {
  test(`TC-release-planned-after-tag-02 start and next leave releaseReady out for ${name}`, async () => {
    const baseline = await arrange();
    const normalStart = await steps.start(baseline.context);
    const normalNext = await steps.next(baseline.context);
    const { context } = await arrange({ milestones });

    const started = await steps.start(context);
    const advanced = await steps.next(context);

    assert.equal('releaseReady' in started, false);
    assert.equal('releaseReady' in advanced, false);
    assert.deepEqual(stable(without(started)).warnings, stable(normalStart).warnings);
    assert.deepEqual(without(advanced), normalNext);
    assert.equal(existsSync(stateFile(context)), false);
  });
}

test('TC-release-planned-after-tag-03 a milestone is named once per count of its closed issues and no more once closed', async () => {
  const { github, context } = await arrange({ milestones: [milestone()] });

  const started = await steps.start(context);
  const first = await steps.next(context);
  github.milestones[0].closed_issues = 4;
  const grown = await steps.next(context);
  const again = await steps.next(context);
  github.milestones[0].state = 'closed';
  const closed = await steps.next(context);

  assert.equal(started.releaseReady[0].issues, 3);
  assert.equal('releaseReady' in first, false);
  assert.deepEqual(grown.releaseReady.map(({ number, issues }) => ({ number, issues })), [{ number: 1, issues: 4 }]);
  assert.equal('releaseReady' in again, false);
  assert.equal('releaseReady' in closed, false);
});

test('TC-release-planned-after-tag-03 a fresh state folder names it in next first', async () => {
  const { context } = await arrange({ milestones: [milestone()] });

  const first = await steps.next(context);

  assert.deepEqual(first.releaseReady.map(({ number, issues }) => ({ number, issues })), [{ number: 1, issues: 3 }]);
});

test('TC-release-planned-after-tag-04 a refused list adds releaseReadyNotRead, changes nothing else and writes no state file', async () => {
  const baseline = await arrange();
  const normalStart = await steps.start(baseline.context);
  const normalNext = await steps.next(baseline.context);
  const { context, github } = await arrange({ milestones: [milestone()], refuse: true });

  const started = await steps.start(context);
  const advanced = await steps.next(context);

  assert.equal(started.releaseReadyNotRead, 'gh: API rate limit exceeded (HTTP 403)');
  assert.equal(advanced.releaseReadyNotRead, 'gh: API rate limit exceeded (HTTP 403)');
  assert.equal('releaseReady' in started, false);
  assert.equal('releaseReady' in advanced, false);
  assert.deepEqual(started.warnings, normalStart.warnings);
  assert.equal(started.ok, normalStart.ok);
  assert.deepEqual(without(advanced), normalNext);
  assert.equal(existsSync(stateFile(context)), false);
  github.restFailures[LIST] = [];
  assert.equal((await steps.next(context)).releaseReady[0].number, 1);
});
