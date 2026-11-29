// Sends a fixture run to the fake service through the analyzer and reads back what the service was sent and which of its keys the schema does not name.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { main } from '../../../analyze/analyze.mjs';
import { loadConfig } from '../../../config/load.mjs';
import { connect } from '../../../service/api.mjs';
import { childEnvironment } from '../../support/cli-shim.mjs';
import { ANALYZER, PRICES, copyRun } from '../support.mjs';

export const SESSION = '11111111-aaaa-bbbb-cccc-000000000001';
export const SCHEMA_GET = 'GET /api/sessions/schema';
export const SESSION_POST = 'POST /api/sessions';

export const reportRequests = (service) => service.state.requests.filter((request) => /\/api\/(sessions|reports)/.test(request));

export function sendRun(service, run, more = ['--session', SESSION]) {
  const argv = [run.journal, '--send', '--prices', PRICES, '--projects', run.projects, ...more];
  return main(argv, { service: connect({ url: service.url, token: service.token }), commonDir: undefined });
}

/** Sends the basic fixture run as the relay does, through the analyzer as a child process; answers what it printed and the configured repository. */
export async function sendByCommand(service) {
  const basic = copyRun('basic');
  const child = childEnvironment();
  const { service: names, repository } = loadConfig(child.cwd);
  const env = { ...child.env, [names.urlVariable]: service.url, [names.tokenVariable]: service.token };
  const { stdout } = await promisify(execFile)(process.execPath, [ANALYZER, basic.journal, '--send', '--session', SESSION, '--prices', PRICES, '--projects', basic.projects], { env, cwd: child.cwd });
  return { printed: JSON.parse(stdout), repository, journal: basic.journal };
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function nodeOf(schema, root, value) {
  const node = schema?.$ref ? root.$defs[schema.$ref.split('/').at(-1)] : schema;
  if (!Array.isArray(node?.anyOf)) return node;
  return node.anyOf.map((branch) => nodeOf(branch, root, value)).find((branch) => (Array.isArray(value) ? branch.type === 'array' : branch.type === 'object'));
}

/** The dotted paths of the keys in `value` that the schema names nowhere, loose objects aside. */
export function unnamedPaths(value, schema, root = schema, path = '') {
  if (value === null || typeof value !== 'object') return [];
  const node = nodeOf(schema, root, value);
  if (Array.isArray(value)) return value.flatMap((item, index) => unnamedPaths(item, node?.items, root, `${path}${index}.`));
  if (!isObject(node)) return [];
  if (node.properties) return Object.entries(value).flatMap(([key, inner]) => (key in node.properties ? unnamedPaths(inner, node.properties[key], root, `${path}${key}.`) : [`${path}${key}`]));
  if (isObject(node.additionalProperties)) return Object.entries(value).flatMap(([key, inner]) => unnamedPaths(inner, node.additionalProperties, root, `${path}${key}.`));
  return [];
}
