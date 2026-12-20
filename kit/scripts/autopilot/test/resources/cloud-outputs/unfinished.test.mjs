import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { json, restoreRunner, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { world } from '../in-cloud/support.mjs';
import { runOut, textAt } from './support.mjs';

afterEach(() => restoreRunner());

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const MADE = "write('boards/landmarks.json', 'new');";
const stoppedOnceAsked = (call, fake) => (fake.of('ecs stop-task').length > 0 ? stoppedTask({ exitCode: 0 }) : taskState('RUNNING'));

const ENDS = [
  { name: 'exit 1 of the command', body: `${MADE}\nprocess.exitCode = 1;`, code: 1, line: 'failed with 1 in the cloud', marked: false },
  { name: 'exit 1 of the task with the output whole in its log', script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 1 })] }, code: 1, line: 'failed with 1 in the cloud' },
  { name: 'the limit of 30 min', script: { 'ecs describe-tasks': stoppedOnceAsked }, code: 124, line: 'timed out in the cloud at its limit of 30 min' },
  { name: 'SIGINT', script: { 'ecs run-task': [started()], 'ecs describe-tasks': [taskState('RUNNING')] }, stop: true, code: 130, line: 'stopped by SIGINT in the cloud' },
  { name: 'the vCPU quota of run-task', script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] }, code: 125, line: `no verdict of the cloud: ${VCPU_LIMIT}`, marked: null },
];

for (const { name, body = MADE, script, stop, code, line, marked = true } of ENDS) {
  for (const old of ['old', null]) {
    test(`TC-cloud-run-outputs-04 ${name} writes no output ${old ? 'over the file' : 'where there is none'}`, async () => {
      const { api } = world();
      if (old) writeFiles(api, { 'boards/landmarks.json': old });
      const stopping = new AbortController();
      const during = () => {
        if (stop) stopping.abort('SIGINT');
      };

      const ended = await runOut(api, ['boards/landmarks.json'], body, { script, during, signal: stopping.signal });

      assert.equal(ended.code, code, ended.stderr.join('\n'));
      assert.ok(ended.last.startsWith(`resources run: ${line} (`), ended.last);
      assert.equal(ended.stderr.some((text) => text.includes('brought back')), false);
      assert.equal(textAt(join(api, 'boards', 'landmarks.json')), old);
      assert.equal(ended.ran ? ended.ran.lines.some((text) => text.startsWith('autopilot-output-')) : null, marked);
      assert.equal(ended.stdout.includes('autopilot-output-'), false);
    });
  }
}
