import { TEMP } from '../../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useConfig } from '../../../../../config/active.mjs';
import { validConfig } from '../../../../../config/load.mjs';
import { sandboxConfig, writeFiles } from '../../../../config/support.mjs';
import { runCloud, world } from '../../../../resources/in-cloud/support.mjs';
import { fakeAws, restoreRunner } from '../../support.mjs';
import { COMMAND, SCRIPT, ended, exampleScript, proofOf, watchScript } from '../support.mjs';

const SCRIPTS = fileURLToPath(new URL('../../../../../', import.meta.url));
const VALUES = { EXAMPLE_DATABASE: 'pg://x7', EXAMPLE_OTHER: 'pg://y8' };
const NAMED = { secretVariables: ['EXAMPLE_DATABASE'] };

Object.assign(process.env, VALUES);
after(() => Object.keys(VALUES).forEach((name) => delete process.env[name]));

let undo = () => {};

afterEach(() => {
  undo();
  undo = () => {};
  restoreRunner();
});

/** Runs `words` in the cloud for the project of the cases with `active` as the active configuration and the script answered by `run`. */
async function ranWith({ active, words, run }) {
  fakeAws();
  const { api } = world({ remote: COMMAND, project: NAMED });
  const { unwrap } = watchScript({ run });
  const previous = useConfig(active);
  undo = () => {
    unwrap();
    useConfig(previous);
  };
  const ran = await runCloud(['--cwd', api, '--', ...words]);
  return { ...ran, log: readFileSync(ran.last.match(/, log (.*)\)$/)[1], 'utf8') };
}

/** The kit's scripts laid out as the machine's copy has them, with no configuration above them. */
function machineCopy() {
  const root = mkdtempSync(join(TEMP, 'machine-copy-'));
  const shipped = (path) => !['test', 'live'].includes(relative(SCRIPTS, path).split(sep)[0]);
  cpSync(SCRIPTS, join(root, 'scripts', 'autopilot'), { recursive: true, filter: shipped });
  assert.equal(existsSync(join(root, 'autopilot.config.json')), false);
  return join(root, 'scripts', 'autopilot', 'resources', 'resources.mjs');
}

test('TC-own-cloud-script-05 run cloud of the machine\'s copy, with no configuration above it, hides the secrets of the project it runs for', () => {
  const { root, api } = world({ remote: COMMAND, project: NAMED });
  writeFiles(root, { [SCRIPT]: exampleScript('console.log(`using ${process.env.EXAMPLE_DATABASE}`);\n') });

  const { status, stdout, stderr } = spawnSync(process.execPath, [machineCopy(), 'run', 'cloud', '--holder', 'session-a', '--cwd', api, '--', 'node', '--version'], { cwd: TEMP, encoding: 'utf8', windowsHide: true });

  assert.equal(status, 0, stderr);
  assert.match(stdout, /\nusing <hidden>\n/);
  assert.match(stderr, /resources run: passed in the cloud/);
});

test('TC-own-cloud-script-05 run cloud with the scripts of another project hides the secrets of the project it runs for', async () => {
  const active = validConfig({ ...sandboxConfig(), secretVariables: ['EXAMPLE_OTHER'] });

  const ran = await ranWith({ active, words: ['pytest'], run: () => ended(1, '', 'no answer of pg://x7 nor pg://y8\n') });

  assert.ok(ran.last.startsWith('resources run: no verdict of the cloud: the script ended with 1 before the check started: no answer of <hidden> nor pg://y8 ('), ran.last);
  assert.match(ran.log, /\nno answer of <hidden> nor pg:\/\/y8\n/);
});

for (const { name, code, line } of [{ name: 'passes', code: 0, line: 'passed' }, { name: 'fails', code: 3, line: 'failed with 3' }]) {
  test(`TC-own-cloud-script-05 a secret among the words of a free command that ${name} is hidden in the last line of the log too`, async () => {
    const { log } = await ranWith({ active: null, words: ['pytest', '--db=pg://x7'], run: (call) => ended(0, proofOf(call).start + proofOf(call).end(code)) });

    assert.ok(log.startsWith('$ pytest --db=<hidden>\n'), log);
    assert.ok(log.endsWith(`\n=> run: pytest --db=<hidden> ${line}\n\n`), log);
  });
}
