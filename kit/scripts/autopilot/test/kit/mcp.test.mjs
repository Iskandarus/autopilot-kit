import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { sandboxConfig } from '../config/support.mjs';
import { LOCK_FILE, commitAll, kit, kitSource, lockOf, read, run, sampleProject, snapshot } from './support.mjs';

const source = kitSource();

const removeConfig = (root) => rmSync(`${root}/autopilot.config.json`);

const withService = (urlVariable, tokenVariable) => ({ 'autopilot.config.json': `${JSON.stringify({ ...sandboxConfig(), service: { urlVariable, tokenVariable } }, null, 2)}\n` });

const installed = (service) => {
  const root = sampleProject(withService(...service));
  const result = kit(root, 'install', '--from', source.url, '--ref', 'v1');
  assert.equal(result.code, 0, result.stderr);
  return { root, result };
};

const expectedText = (url, token) => `${JSON.stringify({ mcpServers: { roadmap: { type: 'http', url: `\${${url}}/mcp`, headers: { Authorization: `Bearer \${${token}}` } } } }, null, 2)}\n`;

test('TC-kit-mcp-token-names-01 install writes .mcp.json from the service variable names of the configuration', () => {
  const { root, result } = installed(['ALPHA_API_URL', 'ALPHA_API_TOKEN']);

  assert.deepEqual(JSON.parse(read(root, '.mcp.json')).mcpServers.roadmap, { type: 'http', url: '${ALPHA_API_URL}/mcp', headers: { Authorization: 'Bearer ${ALPHA_API_TOKEN}' } });
  assert.doesNotMatch(read(root, '.mcp.json'), /AUTOPILOT_API_/);
  assert.match(read(root, '.mcp.json'), /\n$/);
  assert.match(result.stdout, /^seeded \.mcp\.json$/m);
});

test('TC-kit-mcp-token-names-02 two projects with different variable names each get their own token variable', () => {
  const alpha = read(installed(['ALPHA_API_URL', 'ALPHA_API_TOKEN']).root, '.mcp.json');
  const beta = read(installed(['BETA_API_URL', 'BETA_API_TOKEN']).root, '.mcp.json');

  assert.match(alpha, /ALPHA_API_URL[\s\S]*ALPHA_API_TOKEN/);
  assert.doesNotMatch(alpha, /BETA_/);
  assert.match(beta, /BETA_API_URL[\s\S]*BETA_API_TOKEN/);
  assert.doesNotMatch(beta, /ALPHA_/);
  assert.notEqual(alpha, beta);
});

test('TC-kit-mcp-token-names-03 the names of this project give back the text of its own .mcp.json', () => {
  const { root } = installed(['AUTOPILOT_API_URL', 'AUTOPILOT_API_TOKEN']);

  assert.equal(read(root, '.mcp.json'), expectedText('AUTOPILOT_API_URL', 'AUTOPILOT_API_TOKEN'));
  assert.equal(read(root, '.mcp.json'), '{\n  "mcpServers": {\n    "roadmap": {\n      "type": "http",\n      "url": "${AUTOPILOT_API_URL}/mcp",\n      "headers": {\n        "Authorization": "Bearer ${AUTOPILOT_API_TOKEN}"\n      }\n    }\n  }\n}\n');
});

test('TC-kit-mcp-token-names-04 an existing .mcp.json is kept whole by install and update and is not in the lock', () => {
  const own = `${JSON.stringify({ mcpServers: { roadmap: { type: 'http', url: '${MINE_URL}/mcp', headers: { Authorization: 'Bearer ${MINE_TOKEN}' } }, other: { type: 'stdio', command: 'x' } } }, null, 2)}\n`;
  const root = sampleProject({ '.mcp.json': own });
  const unchanged = () => {
    assert.equal(run(['status', '--porcelain', '--', '.mcp.json'], root), '');
    assert.equal(read(root, '.mcp.json'), own);
  };

  const install = kit(root, 'install', '--from', source.url, '--ref', 'v1');
  commitAll(root, 'kit v1');
  unchanged();
  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(install.code, 0, install.stderr);
  assert.equal(update.code, 0, update.stderr);
  assert.doesNotMatch(install.stdout, /seeded \.mcp\.json/);
  assert.match(install.stdout, /, 2 kept as the project's/);
  assert.match(update.stdout, /1 changed/);
  assert.doesNotMatch(update.stdout, /\.mcp\.json/);
  unchanged();
  assert.equal(Object.keys(lockOf(root).files).includes('.mcp.json'), false);
});

test('TC-kit-mcp-token-names-05 install refuses a project whose configuration does not load and writes nothing', () => {
  const cases = [
    { files: {}, remove: true, cause: /autopilot\.config\.json: the file is missing/ },
    { files: withService('alpha_url', 'ALPHA_API_TOKEN'), cause: /service\.urlVariable/ },
    { files: withService('ALPHA_API_URL', '1ALPHA'), cause: /service\.tokenVariable/ },
  ];
  for (const { files, remove, cause } of cases) {
    const root = sampleProject(files);
    if (remove) removeConfig(root);
    const before = snapshot(root);
    const temp = readdirSync(TEMP).sort();

    const result = kit(root, 'install', '--from', source.url, '--ref', 'v1');

    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stderr, cause);
    assert.deepEqual(snapshot(root), before);
    assert.equal(existsSync(`${root}/.mcp.json`), false);
    assert.equal(existsSync(`${root}/${LOCK_FILE}`), false);
    assert.deepEqual(readdirSync(TEMP).sort(), temp);
  }
});
