// The project's .mcp.json, filled from the service variable names of its configuration.

import { ConfigError, loadConfig } from '../../config/load.mjs';
import { refuse } from '../git.mjs';

export const MCP_FILE = '.mcp.json';

export const mcpOf = (config) => ({
  mcpServers: {
    roadmap: {
      type: 'http',
      url: `\${${config.service.urlVariable}}/mcp`,
      headers: { Authorization: `Bearer \${${config.service.tokenVariable}}` },
    },
  },
});

export const mcpText = (config) => `${JSON.stringify(mcpOf(config), null, 2)}\n`;

export function mcpBytes(root) {
  try {
    return Buffer.from(mcpText(loadConfig(root)));
  } catch (error) {
    if (error instanceof ConfigError) refuse(`${MCP_FILE} is filled from the configuration, which does not load: ${error.message.replace(/\.$/, '')}`);
    throw error;
  }
}
