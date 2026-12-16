import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { entrypoint, served, tarGz } from '../image/support.mjs';
import { ENTRY, REMOTE, SHORT, fakeAws, removeAccounts, restoreRunner, runStep, stoppedTask, writeAccounts } from '../support.mjs';
import { probeProject, restoreWorld, sentOverride } from './support.mjs';

afterEach(() => {
  restoreRunner();
  restoreWorld();
  removeAccounts();
});

const OWN_TEMP = readFileSync(new URL('../../../../checks/remote/wrappers/own-temp.mjs', import.meta.url), 'utf8');
const STEPS = [['node', 'steps/one.mjs'], ['node', 'steps/two.mjs', '--add-project']];
const PRINT_LOG = ['node', '-e', "process.stdout.write(require('node:fs').readFileSync('../../steps.log', 'utf8'))"];
const APPEND = (text) => `import { appendFileSync } from 'node:fs';\nappendFileSync('steps.log', ${text});\n`;
const TREE = tarGz({
  'steps/': '',
  'steps/one.mjs': APPEND("'one\\n'"),
  'steps/two.mjs': APPEND("['two', ...process.argv.slice(2)].join(' ') + '\\n'"),
  'a/': '',
  'a/b/': '',
});
const OVERRIDES_MOST = 8192;

const FORMS = {
  complete: () => ({ ...REMOTE, before: STEPS }),
  short: () => {
    writeAccounts({ main: ENTRY });
    return { ...SHORT, before: STEPS };
  },
};

/** The check `probe` of `a/b` run by name on the fake `aws` with `remote` and `ownTemp`: the override sent, the overrides' length and the text of the log. */
async function sent(remote, ownTemp) {
  const where = probeProject(PRINT_LOG, { folder: 'a/b', remote, fields: { ownTemp } });
  const fake = fakeAws({ script: { 'ecs describe-tasks': [stoppedTask()] } });
  const { json } = await runStep(['probe', where.commit], { root: where.root });
  return { ...sentOverride(fake), length: JSON.stringify(fake.of('ecs run-task')[0].parameters[1]).length, log: readFileSync(json.log, 'utf8') };
}

for (const [form, remote] of Object.entries(FORMS)) {
  for (const ownTemp of [true, false]) {
    test(`TC-container-commit-steps-02 the steps of the ${form} section run in order at the root before a check of a/b with ownTemp ${ownTemp}`, async (t) => {
      const { command, env, length, log } = await sent(remote(), ownTemp);

      assert.ok(log.startsWith(`$ ${PRINT_LOG.join(' ')}\n`), log);
      assert.ok(length < OVERRIDES_MOST, String(length));
      assert.deepEqual(command.slice(-PRINT_LOG.length), PRINT_LOG);
      const url = await served(t, (response) => response.end(TREE));
      const container = await entrypoint(command, { ...process.env, ...env, AUTOPILOT_ARCHIVE_URL: url });
      assert.deepEqual(container, { code: 0, stdout: 'one\ntwo --add-project\n', stderr: '' });
    });
  }
}

for (const before of [undefined, []]) {
  test(`TC-container-commit-steps-02 with ${before ? 'an empty' : 'no'} before the command is sent as configured`, async () => {
    const remote = before ? { ...REMOTE, before } : REMOTE;

    assert.deepEqual((await sent(remote, false)).command, PRINT_LOG);
    restoreWorld();
    assert.deepEqual((await sent(remote, true)).command, ['node', '--input-type=module', '-e', OWN_TEMP, '--', ...PRINT_LOG]);
  });
}
