import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, validConfig } from '../../../config/load.mjs';
import { sandboxConfig } from '../support.mjs';

const load = (flow) => validConfig({ ...sandboxConfig(), flow });

test('TC-review-by-code-06 no section flow and an empty one leave flow.review off, and true turns it on', () => {
  assert.equal(validConfig(sandboxConfig()).flow.review, false);
  assert.equal(load({}).flow.review, false);
  assert.equal(load({ review: false }).flow.review, false);
  assert.equal(load({ review: true }).flow.review, true);
});

test('flow.launch is off unless it is true, whatever the other switches are', () => {
  assert.ok(!load({ review: true, next: true }).flow.launch);
  assert.equal(load({ launch: false }).flow.launch, false);
  assert.deepEqual(load({ launch: true }).flow, { review: false, next: false, launch: true });
});

const WRONG = [
  [{ launch: 1 }, 'flow.launch must be true or false.'],
  [{ review: 'yes' }, 'flow.review must be true or false.'],
  [{ review: null }, 'flow.review must be true or false.'],
  [{ reviews: true }, 'flow.reviews is not a field.'],
  [null, 'flow must be an object.'],
  [[], 'flow must be an object.'],
];

for (const [flow, line] of WRONG) {
  test(`TC-review-by-code-06 the section flow ${JSON.stringify(flow)} is refused with its field named`, () => {
    assert.throws(() => load(flow), (error) => error instanceof ConfigError && error.message === `autopilot.config.json: ${line}`);
  });
}
