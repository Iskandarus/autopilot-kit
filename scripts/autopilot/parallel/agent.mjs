// The task's card on the GitHub Project: its Agent field names who works on the task.

import { config } from '../config/active.mjs';
import { addOptions, createSelectField } from './fields/options.mjs';
import { findField, trySetSelect } from './fields/select.mjs';

export const AGENT_FIELD = 'Agent';
export const NO_AGENT = 'none';

/** The roles that own branches, in the order of the configuration. */
export const branchRoles = () => Object.keys(config().roles);

export const agentOptions = () => [...branchRoles(), ...Object.keys(config().agents)];

export function agentDescriptions() {
  const { roles, agents } = config();
  return { ...Object.fromEntries(Object.entries(roles).map(([name, role]) => [name, role.description])), ...agents };
}

/** Answers as addOptions does, with `created` when the board had no such field. */
export function ensureAgentField(root) {
  const field = findField(root, AGENT_FIELD);
  if (field) return { created: false, ...addOptions(root, field, agentOptions(), agentDescriptions()) };
  createSelectField(root, AGENT_FIELD, agentOptions(), agentDescriptions());
  return { created: true, added: [], waiting: null, refused: null };
}

export function roleOfBranch(branch) {
  const role = String(branch).split('/')[0];
  return branchRoles().includes(role) ? role : null;
}

/** Sets the Agent of the issue's card, or clears it for `none`; the card is opened when `opened` is not given. */
export function trySetAgent(root, number, name, opened) {
  return trySetSelect(root, number, AGENT_FIELD, name === NO_AGENT ? null : name, name, opened);
}
