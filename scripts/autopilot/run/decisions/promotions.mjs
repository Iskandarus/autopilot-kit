// The promotions step: lists every entry of every active decisions file with the file it would move to if it is a standing rule. Read-only.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../config/active.mjs';
import { entriesOf, nameOf } from './entries.mjs';
import { decisionsFolderOf } from './files.mjs';

const PROJECT_FILE = 'CLAUDE.md';
const PROJECT_ROLES = ['common', 'lead'];
const TESTER_ROLE = 'qa';

const agentFile = (agent) => `.claude/agents/${agent}.md`;

function agentsReading(role) {
  const { roles, agents, testers } = config();
  const named = role in roles || role in agents ? [role] : [];
  const testing = role === TESTER_ROLE ? Object.values(testers).map(({ agent }) => agent) : [];
  const found = [...new Set([...named, ...testing])];
  return found.length > 0 ? found : [role];
}

export const targetOf = (role) => (PROJECT_ROLES.includes(role) ? PROJECT_FILE : agentsReading(role).map(agentFile).join(', '));

export function promotionsStep({ root }) {
  const folder = decisionsFolderOf(root);
  if (!existsSync(folder)) return { ok: true, candidates: [] };
  const files = readdirSync(folder).filter((name) => name.endsWith('.md')).sort();
  const candidates = files.flatMap((file) => {
    const role = file.slice(0, -'.md'.length);
    const target = targetOf(role);
    return entriesOf(readFileSync(join(folder, file), 'utf8')).map((entry) => ({ role, name: nameOf(entry), entry, target }));
  });
  return { ok: true, candidates };
}
