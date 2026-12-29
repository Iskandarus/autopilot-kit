import { hostedProject } from '../support.mjs';
import { withService } from '../../support/fake-service.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));

/** The one line and the exit code of `host-tasks` in `project`, over a service whose roadmap is empty, or not readable with `refused`. */
async function printed(project, { args = [], refused = false } = {}) {
  const service = await withService({ rows: [] }, async (made) => made);
  if (refused) service.state.unanswered.add('GET /api/roadmap');
  const env = { ...process.env, AUTOPILOT_SANDBOX_URL: service.url, SANDBOX_AUTOPILOT_TOKEN: service.token };
  try {
    return await new Promise((resolve) => {
      execFile(process.execPath, [SKILL, 'host-tasks', ...args], { cwd: project.root, env }, (error, stdout) => resolve({ code: error?.code ?? 0, stdout }));
    });
  } finally {
    await service.close();
  }
}

test('the command line prints the answer as one line of JSON', async () => {
  const { code, stdout } = await printed(hostedProject());

  assert.equal(code, 0);
  assert.equal(stdout, `${JSON.stringify({ ok: true, takeable: [], freed: [], waiting: [], nextUntil: null, warnings: [] })}\n`);
});

test('TC-host-waits-for-tasks-03 a roadmap that is not readable ends with exit code 0 and one line with ok false', async () => {
  const { code, stdout } = await printed(hostedProject(), { refused: true });

  assert.equal(code, 0);
  assert.equal(stdout.trimEnd().includes('\n'), false);
  assert.equal(JSON.parse(stdout).ok, false);
});

test('an argument is refused with exit code 0, a configuration that does not fit ends with 2', async () => {
  const refused = await printed(hostedProject(), { args: ['601'] });
  const unfit = await printed(hostedProject({ working: '{' }));

  assert.deepEqual(refused, { code: 0, stdout: `${JSON.stringify({ ok: false, reason: '"601" is an argument too many: host-tasks' })}\n` });
  assert.equal(unfit.code, 2);
  assert.doesNotMatch(JSON.parse(unfit.stdout).reason, /\.$/);
});
