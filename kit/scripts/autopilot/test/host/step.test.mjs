import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { useConfig } from '../../config/active.mjs';
import { SETTINGS } from '../../host/settings.mjs';
import { ARGS, ID, configWith, hostedProject } from './support.mjs';

const SKILL = fileURLToPath(new URL('../../skill.mjs', import.meta.url));
const NO_SERVERS = fileURLToPath(new URL('../../host/no-servers.json', import.meta.url));
const LEFT_OVER = '{"permissions":{"deny":[]}}';

afterEach(() => useConfig(null));

function leaveBuilt({ stateDir, built }) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(built, LEFT_OVER);
}

const expected = (root) => ({ ok: true, name: 'example-sandbox session 3 continue 1a2b3c4d', settings: SETTINGS, mcpConfig: join(root, '.mcp.json'), warnings: [] });

test('TC-host-session-step-01 a project with nothing lifted and a covered token variable gives the kit\'s settings, its .mcp.json and the name, and the left built file is gone', async () => {
  const project = hostedProject();
  leaveBuilt(project);

  assert.deepEqual(await project.hostSession(...ARGS), expected(project.root));
  assert.match(SETTINGS.replaceAll('\\', '/'), /\/scripts\/autopilot\/settings\.json$/);
  assert.equal(existsSync(project.built), false);
});

test('TC-host-session-step-01 a project that sets sessionName gets it in the name in place of the project name', async () => {
  const project = hostedProject({ working: { ...configWith(), sessionName: 'own name' } });

  const answer = await project.hostSession(...ARGS);

  assert.equal(answer.name, 'own name session 3 continue 1a2b3c4d');
  assert.deepEqual(answer, { ...expected(project.root), name: 'own name session 3 continue 1a2b3c4d' });
});

test('TC-host-session-step-01 the command line prints the same answer', () => {
  const project = hostedProject();
  leaveBuilt(project);

  const child = spawnSync(process.execPath, [SKILL, 'host-session', ...ARGS], { cwd: project.root, encoding: 'utf8' });
  const answer = JSON.parse(child.stdout);

  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual({ ...answer, mcpConfig: join(answer.mcpConfig) }, expected(project.root));
  assert.equal(existsSync(project.built), false);
});

for (const [name, mcp, problem] of [
  ['no file', null, '.mcp.json is missing'],
  ['{', '{', '.mcp.json is not valid JSON'],
  ['{"mcpServers":{}}', '{"mcpServers":{}}', '.mcp.json has no roadmap server'],
]) {
  test(`TC-host-session-step-04 a .mcp.json the session cannot use, ${name}, gives a file of the kit with an empty list of servers and the one warning ${problem}`, async () => {
    const project = hostedProject({ mcp });

    const answer = await project.hostSession(...ARGS);

    assert.deepEqual(answer, { ...expected(project.root), mcpConfig: NO_SERVERS, warnings: [problem] });
    assert.deepEqual(JSON.parse(readFileSync(answer.mcpConfig, 'utf8')), { mcpServers: {} });
  });
}

const USAGE = 'host-session <session id> <number> <start|continue|recover>';

for (const [name, args, reason] of [
  ['the id ../x', ['../x', '3', 'continue'], `The session id "../x" is not a plain session id: ${USAGE}.`],
  ['the number 0', [ID, '0', 'continue'], `The number "0" is not a whole number above 0: ${USAGE}.`],
  ['the kind resume', [ID, '3', 'resume'], `The kind "resume" is not start, continue or recover: ${USAGE}.`],
  ['no arguments', [], `The session id is missing: ${USAGE}.`],
  ['no kind', [ID, '3'], `The kind is missing: ${USAGE}.`],
  ['a fourth argument', [...ARGS, 'more'], `"more" is an argument too many: ${USAGE}.`],
]) {
  test(`TC-host-session-step-06 ${name} is refused with a reason that names the argument, and no file is written`, async () => {
    const empty = hostedProject();
    assert.deepEqual(await empty.hostSession(...args), { ok: false, reason });
    assert.equal(existsSync(empty.stateDir), false);

    leaveBuilt(empty);
    await empty.hostSession(...args);
    assert.equal(readFileSync(empty.built, 'utf8'), LEFT_OVER);
  });
}
