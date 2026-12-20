// A step run as a child process under the variables a host sets, with a stand-in gh and a service that does not answer unless one is named.

import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { HOST_VARIABLE } from '../../../run/launch.mjs';
import { OLD_HOST_VARIABLE } from '../../../host/old-names.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { childEnvironment } from '../../support/cli-shim.mjs';

const SKILL = fileURLToPath(new URL('../../../skill.mjs', import.meta.url));
const NO_SERVICE = { AUTOPILOT_API_URL: 'http://127.0.0.1:9', AUTOPILOT_API_TOKEN: 'unused' };
const CONFIG = JSON.stringify({ ...sandboxConfig(), service: { urlVariable: 'AUTOPILOT_API_URL', tokenVariable: 'AUTOPILOT_API_TOKEN' } });
const run = promisify(execFile);

const named = (variables) => [Object.entries(variables).map(([name, value]) => `${name}="${value}"`).join(' and ') || 'neither variable', variables];

export const hostExamples = [{ [HOST_VARIABLE]: '4242' }, { [OLD_HOST_VARIABLE]: '4242' }, { [HOST_VARIABLE]: '4242', [OLD_HOST_VARIABLE]: '1' }].map(named);
export const noHostExamples = [{}, { [HOST_VARIABLE]: '' }, { [HOST_VARIABLE]: '', [OLD_HOST_VARIABLE]: '' }].map(named);

export function childProject() {
  const project = childEnvironment({}, { config: CONFIG });
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/main'], { cwd: project.cwd });
  return project;
}

/** What the step printed, run in `project` with only the host variables `variables` holds. */
export async function runStepIn(variables, words, { project = childProject(), service = NO_SERVICE } = {}) {
  const env = { ...project.env, ...service };
  for (const name of [HOST_VARIABLE, OLD_HOST_VARIABLE]) delete env[name];
  const { stdout } = await run(process.execPath, [SKILL, ...words], { cwd: project.cwd, env: { ...env, ...variables } }).catch((error) => error);
  return JSON.parse(stdout);
}
