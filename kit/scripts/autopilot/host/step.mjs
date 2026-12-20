// The step that gives a program hosting the sessions of a project what one of them starts with: its settings, its MCP file and its name.

import { join } from 'node:path';
import { PLAIN_ID } from '../analyze/read/folders.mjs';
import { config, relayName } from '../config/active.mjs';
import { VARIABLE } from '../config/fields.mjs';
import { mergedConfiguration } from '../entry/notice/lifted-bans.mjs';
import { mcpConfig } from './mcp.mjs';
import { buildSettings } from './settings.mjs';

const BUILT_SETTINGS = 'session-settings.json';
const KINDS = ['start', 'continue', 'recover'];
const USAGE = `host-session <session id> <number> <${KINDS.join('|')}>`;

const ARGUMENTS = [
  { name: 'session id', form: 'a plain session id', fits: (value) => PLAIN_ID.test(value) },
  { name: 'number', form: 'a whole number above 0', fits: (value) => /^[1-9]\d*$/.test(value) },
  { name: 'kind', form: 'start, continue or recover', fits: (value) => KINDS.includes(value) },
];

function refusalOf(args) {
  for (const [index, { name, form, fits }] of ARGUMENTS.entries()) {
    if (args[index] === undefined) return `The ${name} is missing: ${USAGE}.`;
    if (!fits(args[index])) return `The ${name} "${args[index]}" is not ${form}: ${USAGE}.`;
  }
  return args.length > ARGUMENTS.length ? `"${args[ARGUMENTS.length]}" is an argument too many: ${USAGE}.` : null;
}

/** The variables that name the project's own token: the merged configuration's and the working file's, one when they are the same. */
function tokenVariables(root) {
  const merged = mergedConfiguration(root)?.service?.tokenVariable;
  const working = config().service.tokenVariable;
  return [...new Set([typeof merged === 'string' && VARIABLE.test(merged) ? merged : working, working])];
}

export function hostSessionStep({ root, stateDir }, args) {
  const refusal = refusalOf(args);
  if (refusal) return { ok: false, reason: refusal };
  const [id, number, kind] = args;
  const { path: settings, problem, bans } = buildSettings({ root, built: join(stateDir, BUILT_SETTINGS), variables: tokenVariables(root) });
  if (!settings) return { ok: false, reason: `${problem}, so the session would run without a deny it needs: do not start it.` };
  const { file, problem: unusable } = mcpConfig(root);
  const warnings = [...(problem ? [`${problem}, so the ban on ${bans.join(', ')} stays.`] : []), ...(unusable ? [unusable] : [])];
  return { ok: true, name: `${relayName()} session ${number} ${kind} ${id.slice(0, 8)}`, settings, mcpConfig: file, warnings };
}
