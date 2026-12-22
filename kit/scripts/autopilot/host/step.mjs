// The step that gives a program hosting the sessions of a project what one of them starts with: its settings, its MCP file and its name.

import { join } from 'node:path';
import { PLAIN_ID } from '../analyze/read/folders.mjs';
import { config, sessionName } from '../config/active.mjs';
import { CONFIG_FILE, VARIABLE } from '../config/fields.mjs';
import { mergedConfiguration } from '../entry/notice/lifted-bans.mjs';
import { NO_SERVERS, mcpConfig } from './mcp.mjs';
import { buildSettings } from './settings.mjs';

const BUILT_SETTINGS = 'session-settings.json';
const KINDS = ['start', 'continue', 'recover'];
const USAGE = `host-session <session id> <number> <${KINDS.join('|')}>`;

const ARGUMENTS = [
  { name: 'session id', form: 'a plain session id', fits: (value) => PLAIN_ID.test(value) },
  { name: 'number', form: 'a whole number above 0', fits: (value) => /^[1-9]\d*$/.test(value) },
  { name: 'kind', form: 'start, continue or recover', fits: (value) => KINDS.includes(value) },
];

/** A reason as the host takes it: the host's texts add the final period. */
export const hostReason = (reason) => reason.replace(/[.\s]+$/, '');

const refused = (reason) => ({ ok: false, reason: hostReason(reason) });

function refusalOf(args) {
  for (const [index, { name, form, fits }] of ARGUMENTS.entries()) {
    if (args[index] === undefined) return `The ${name} is missing: ${USAGE}.`;
    if (!fits(args[index])) return `The ${name} "${args[index]}" is not ${form}: ${USAGE}.`;
  }
  return args.length > ARGUMENTS.length ? `"${args[ARGUMENTS.length]}" is an argument too many: ${USAGE}.` : null;
}

const ONLY_WORKING = 'only the token variable of the working file is denied';

/** The variables that name the project's own token, of the configuration `merged` on origin/main and of the working file, one when they are the same; a `problem` says why there is none of the merged one. */
function tokenVariables(merged) {
  const working = config().service.tokenVariable;
  if (merged === null) return { variables: [working], problem: `${CONFIG_FILE} on origin/main cannot be read, so no ban is lifted and ${ONLY_WORKING}.` };
  const variable = merged.service?.tokenVariable;
  if (typeof variable === 'string' && VARIABLE.test(variable)) return { variables: [...new Set([variable, working])] };
  return { variables: [working], problem: `service.tokenVariable of ${CONFIG_FILE} on origin/main is missing or not of its form, so ${ONLY_WORKING}.` };
}

export function hostSessionStep({ root, stateDir }, args) {
  const refusal = refusalOf(args);
  if (refusal) return refused(refusal);
  const [id, number, kind] = args;
  const merged = mergedConfiguration(root);
  const { variables, problem: undenied } = tokenVariables(merged);
  const { path: settings, problem, bans } = buildSettings({ merged, built: join(stateDir, BUILT_SETTINGS), variables });
  if (!settings) return refused(`${problem}, so the session would run without a deny it needs: do not start it.`);
  const { file, problem: unusable } = mcpConfig(root);
  const warnings = [...(undenied ? [undenied] : []), ...(problem ? [`${problem}, so the ban on ${bans.join(', ')} stays.`] : []), ...(unusable ? [unusable] : [])];
  return { ok: true, name: `${sessionName()} session ${number} ${kind} ${id.slice(0, 8)}`, settings, mcpConfig: file ?? NO_SERVERS, warnings };
}
