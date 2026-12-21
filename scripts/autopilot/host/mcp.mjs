// The MCP servers a hosted session loads: those of the project's own .mcp.json when it names the roadmap server, otherwise none.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MCP_FILE = '.mcp.json';
const ROADMAP = 'roadmap';

/** The kit's MCP file with an empty list of servers, for a session that cannot use the project's own. */
export const NO_SERVERS = fileURLToPath(new URL('./no-servers.json', import.meta.url));

export const MISSING = `${MCP_FILE} is missing`;
export const NOT_JSON = `${MCP_FILE} is not valid JSON`;
export const NO_ROADMAP = `${MCP_FILE} has no roadmap server`;

function problemOf(file) {
  if (!existsSync(file)) return MISSING;
  try {
    const servers = JSON.parse(readFileSync(file, 'utf8'))?.mcpServers;
    return servers && typeof servers === 'object' && ROADMAP in servers ? null : NO_ROADMAP;
  } catch (error) {
    return error instanceof SyntaxError ? NOT_JSON : `${MCP_FILE} cannot be read: ${error.code ?? error.message}`;
  }
}

/** The path of the project's MCP file, or null with the problem that keeps a session from using it. */
export function mcpConfig(root) {
  const file = join(root, MCP_FILE);
  const problem = problemOf(file);
  return { file: problem ? null : file, problem };
}
