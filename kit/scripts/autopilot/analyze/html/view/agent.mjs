// One agent row of a session: its role, model, tokens, share, cost, requests, contexts, task and short id, with data attributes for the script.

import { text } from '../../../service/texts.mjs';
import { escape, ratioPercent, shortTokens, unknown } from '../format.mjs';

const THOUSAND = 1000;

const thousands = (value) => (Number.isFinite(value) ? `${(value / THOUSAND).toFixed(1)} K` : 'n/a');
const dollars = (cost) => (cost === null || cost === undefined ? text('reportUnpriced') : `$${cost.toFixed(2)}`);

export function agentRow(agent) {
  const attributes = [
    `data-id="${escape(agent.id)}"`,
    `data-role="${escape(agent.role)}"`,
    `data-task="${escape(agent.task)}"`,
    `data-tokens="${escape(agent.tokens)}"`,
    `data-share="${escape(agent.runShare ?? 0)}"`,
    `data-requests="${escape(agent.requests)}"`,
  ].join(' ');
  const cell = (key, value) => `<span><small>${escape(text(key))}</small><b>${escape(value)}</b></span>`;
  const cells = [
    cell('reportAgentModel', agent.model ?? unknown()),
    cell('reportAgentTokens', shortTokens(agent.tokens)),
    cell('reportAgentShare', ratioPercent(agent.runShare)),
    cell('reportAgentCost', dollars(agent.cost)),
    cell('reportAgentRequests', agent.requests),
    cell('reportAgentPeak', thousands(agent.peak)),
    cell('reportAgentLast', thousands(agent.last)),
    cell('reportAgentTask', agent.task),
    cell('reportAgentId', agent.short),
  ].join('');
  return `<li class="agent" ${attributes}><span class="role">${escape(agent.role)}</span>${cells}</li>`;
}
