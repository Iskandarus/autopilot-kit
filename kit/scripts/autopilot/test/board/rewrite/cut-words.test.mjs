import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { heldFile } from '../../../parallel/fields/held-values.mjs';
import { steps } from '../../../skill.mjs';
import { apiBack, arrange, closeService } from './arrange.mjs';

afterEach(() => closeService());

test('TC-ready-for-test-status-08 a cut in the read after the rewrite does not send the owner to gh auth', async () => {
  const { github, context } = await arrange('Status');
  github.cutAfterRewrite = true;

  const result = await steps.start(context);

  assert.deepEqual(result.valuesLeft.map(({ left }) => left), [5]);
  assert.equal(result.warnings.some((warning) => warning.includes('gh auth refresh')), false);
  assert.ok(result.warnings.some((warning) => warning.includes('values wait on disk') && warning.includes('rate limit')));
});

for (const damaged of ['{ not json', '[]', 'null']) {
  test(`TC-ready-for-test-status-08 a file holding ${damaged} neither crashes start or next nor lets a rewrite run`, async () => {
    const { github, context } = await arrange('Status');
    const file = heldFile(context.root, 'Status');
    github.refuseRestoresFrom = 1;
    await steps.start(context);
    apiBack(github);
    github.rewrites.length = 0;
    writeFileSync(file, damaged);

    const started = await steps.start(context);
    const lists = await steps.next(context);

    assert.deepEqual(started.valuesLeft, [{ field: 'Status', left: null, file }]);
    assert.deepEqual(lists.valuesLeft, [{ field: 'Status', left: null, file }]);
    assert.ok(started.warnings.some((warning) => warning.includes(file)));
    assert.match(lists.warning, /does not hold card values/);
    assert.deepEqual(github.rewrites, []);
  });
}
