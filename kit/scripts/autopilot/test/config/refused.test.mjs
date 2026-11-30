import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { loadConfig } from '../../config/load.mjs';
import { connect, settingsFromEnvironment } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { childEnvironment } from '../support/cli-shim.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { sandboxConfig, writeConfig } from './support.mjs';

const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));
const RELAY = fileURLToPath(new URL('../../relay.mjs', import.meta.url));
const ANALYZE = fileURLToPath(new URL('../../analyze/analyze.mjs', import.meta.url));
const LAST_RESORT_MS = 10 * 60 * 1000;
const SANDBOX_TOKEN = 'k-sb-9f3c1e';
const PROJECT_TOKEN = 'k-example-77d0a2';
const LITERAL = 'k-sb-literal-5b8e44';

let service;

before(async () => {
  service = await fakeService();
});

after(() => service.close());

const changed = (change) => {
  const raw = sandboxConfig();
  change(raw);
  return raw;
};

const EXAMPLES = [
  ['no autopilot.config.json', null, null],
  ['no repository', changed((raw) => { delete raw.repository; }), 'repository'],
  ['no token variable', changed((raw) => { delete raw.service.tokenVariable; }), 'service.tokenVariable'],
  ['a token field holding a literal value', changed((raw) => { raw.service.token = LITERAL; }), 'service.token'],
  ['a token variable holding a literal value', changed((raw) => { raw.service.tokenVariable = LITERAL; }), 'service.tokenVariable'],
  ['an area check with an empty command', changed((raw) => { raw.checks.areas[0].checks[1].run = []; }), 'checks.areas[0].checks[1].run'],
  ['two roles owning the same folder', changed((raw) => { raw.roles.docs.folders = ['api/']; }), 'roles.docs.folders'],
  ['decision files without lead', changed((raw) => { raw.decisionFiles = ['common', 'qa']; }), 'decisionFiles'],
  ['a hooks path with a drive letter', changed((raw) => { raw.hooksPath = 'C:/hooks'; }), 'hooksPath'],
  ['a hooks path with a backslash', changed((raw) => { raw.hooksPath = '..\\\\hooks'; }), 'hooksPath'],
];

const RUNS = [[SKILL, 'start'], [SKILL, 'next'], [SKILL, 'begin', '7', 'backend/login'], [RELAY], [ANALYZE, '--send']];

function leaves(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(leaves);
  return value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : [];
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const holds = (line, value) => new RegExp(`(?<![\\w-])${escaped(value)}(?![\\w-])`).test(line);

for (const [name, raw, field] of EXAMPLES) {
  test(`TC-autopilot-project-config-03 TC-machine-load-01 ${name}: every step exits 2 with one line naming the file${field ? ` and ${field}` : ''}, no value, and no request`, () => {
    const ghLog = join(mkdtempSync(join(tmpdir(), 'config-gh-')), 'gh.log');
    const extra = { AUTOPILOT_SANDBOX_URL: service.url, AUTOPILOT_SANDBOX_TOKEN: SANDBOX_TOKEN, AUTOPILOT_API_URL: service.url, AUTOPILOT_API_TOKEN: PROJECT_TOKEN, FAKE_GH_LOG: ghLog, NODE_NO_WARNINGS: '1' };
    const { cwd, env } = childEnvironment(extra, { config: raw === null ? null : JSON.stringify(raw) });
    const values = [...leaves(raw ?? {}), ...leaves(extra), LITERAL].filter((value) => value.length >= 3);

    for (const [script, ...args] of RUNS) {
      const child = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8', timeout: LAST_RESORT_MS });
      const lines = `${child.stdout}${child.stderr}`.trim().split('\n');
      const where = [script === SKILL ? args[0] : basename(script), name].join(': ');
      assert.equal(child.status, 2, `${where}: status ${child.status}, signal ${child.signal}, error ${child.error}`);
      assert.equal(lines.length, 1, where);
      assert.match(lines[0], /autopilot\.config\.json: /, where);
      if (field) assert.ok(lines[0].includes(`${field} `), `${where}: ${lines[0]}`);
      for (const value of values) assert.ok(!holds(lines[0], value), `${where}: holds a value`);
    }
    assert.equal(existsSync(ghLog), false);
    assert.deepEqual(service.state.requests, []);
  });
}

test('TC-autopilot-project-config-03 a token variable that is not set makes start warn AUTOPILOT_SANDBOX_TOKEN is not set and print no value', async () => {
  fakeGitHub();
  const folder = mainFolder();
  writeConfig(folder.root, sandboxConfig());
  useConfig(loadConfig(folder.root));
  const settings = settingsFromEnvironment({ AUTOPILOT_SANDBOX_URL: service.url, AUTOPILOT_API_TOKEN: PROJECT_TOKEN });

  const result = await steps.start({ ...folder, service: connect(settings) });

  assert.ok(result.warnings.includes('AUTOPILOT_SANDBOX_TOKEN is not set: the owner gets no cards and the roadmap is not readable.'), result.warnings.join(' | '));
  const printed = JSON.stringify(result);
  assert.ok(!printed.includes(PROJECT_TOKEN));
  assert.ok(!printed.includes(service.url));
  assert.deepEqual(service.state.requests, []);
});
