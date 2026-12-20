import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { hostExamples, noHostExamples, runStepIn } from '../../host/names/support.mjs';
import { test } from 'node:test';

const REFUSAL = "A session of a run's host does not run cleanup: the host reports and clears this session after it ends. Nothing was sent or deleted.";

for (const [name, variables] of hostExamples) {
  test(`TC-run-host-names-01 cleanup S1 run as a process with ${name} is refused as a session of a host`, async () => {
    assert.deepEqual(await runStepIn(variables, ['cleanup', 'S1']), { ok: false, cleared: false, reason: REFUSAL });
  });
}

for (const [name, variables] of noHostExamples) {
  test(`TC-run-host-names-02 cleanup S1 run as a process with ${name} is not refused as a session of a host`, async () => {
    const printed = await runStepIn(variables, ['cleanup', 'S1']);

    assert.equal(printed.ok, false);
    assert.equal(printed.reason, 'There is no open run journal to report: nothing was deleted.');
  });
}
