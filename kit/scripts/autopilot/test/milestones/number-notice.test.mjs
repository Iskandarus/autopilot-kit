import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../config/active.mjs';
import { steps } from '../../skill.mjs';
import { text } from '../../service/texts.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

const services = [];
const previous = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  if (previous.length > 0) useConfig(previous.pop());
});

async function arrange({ release, existing = false, noticesRoute = true } = {}) {
  const service = await fakeService({ noticesRoute });
  services.push(service);
  const github = fakeGitHub({ journal: [] });
  github.milestones = existing ? [{ number: 4, title: 'v15', state: 'open' }] : [];
  if (release) previous.push(useConfig({ ...config(), release: { ...config().release, ...release } }));
  return { service, context: { ...mainFolder(), service: service.client() } };
}

const CREATE = ['--create', 'v15', '--due', '2026-12-28'];

test('TC-release-planned-after-tag-07 a made milestone tells the owner its number and date and answers told', async () => {
  const { service, context } = await arrange();

  const result = await steps.milestone(context, CREATE);

  assert.equal(result.ok, true);
  assert.equal(result.told, true);
  assert.deepEqual(service.state.notices.map((notice) => notice.text), [text('releaseNumber', { title: 'v15', date: '2026-12-28' })]);
});

test('TC-release-planned-after-tag-07 a milestone with no due date tells its number alone', async () => {
  const { service, context } = await arrange();

  const result = await steps.milestone(context, ['--create', 'v15']);

  assert.equal(result.told, true);
  assert.deepEqual(service.state.notices.map((notice) => notice.text), [text('releaseNumberUndated', { title: 'v15' })]);
});

test('TC-release-planned-after-tag-07 tellNumber false sends no notice and the answer has no told', async () => {
  const { service, context } = await arrange({ release: { tellNumber: false } });

  const result = await steps.milestone(context, CREATE);

  assert.equal(result.ok, true);
  assert.equal('told' in result, false);
  assert.deepEqual(service.state.notices, []);
});

test('TC-release-planned-after-tag-07 an existing milestone sends no notice', async () => {
  const { service, context } = await arrange({ existing: true });

  const result = await steps.milestone(context, CREATE);

  assert.equal(result.already, true);
  assert.equal('told' in result, false);
  assert.deepEqual(service.state.notices, []);
});

test('TC-release-planned-after-tag-07 a refused notice leaves the milestone made and answers told false with a reason', async () => {
  const { service, context } = await arrange({ noticesRoute: false });

  const result = await steps.milestone(context, CREATE);

  assert.equal(result.ok, true);
  assert.equal(result.number, 1);
  assert.equal(result.told, false);
  assert.equal(typeof result.toldReason, 'string');
  assert.deepEqual(service.state.notices, []);
});
