// A project whose sessions a host starts: a real repository in a temp main folder with its configuration merged on origin/main, on local main and in the working file, and the step run in it.

import { mainFolder } from '../support/sandbox.mjs';
import { join } from 'node:path';
import { openProject } from '../../config/active.mjs';
import { runStep } from '../../skill.mjs';
import { sandboxConfig, writeConfig, writeFiles } from '../config/support.mjs';
import { committedConfigs } from './lifted-bans/support.mjs';

export const ID = '1a2b3c4d-0000-4000-8000-000000000000';
export const ARGS = [ID, '3', 'continue'];
export const COVERED = 'SANDBOX_AUTOPILOT_TOKEN';
export const UNCOVERED = 'EXAMPLE_SECRET';
export const ROADMAP_MCP = '{"mcpServers":{"roadmap":{"type":"http","url":"http://example.test/mcp"}}}';

export function configWith({ bans, tokenVariable = COVERED } = {}) {
  const base = sandboxConfig();
  return { ...base, service: { ...base.service, tokenVariable }, ...(bans ? { liftedBans: bans } : {}) };
}

/** A project with `merged` on origin/main (none when null), `local` committed on local main, `working` in the working file and `mcp` as its .mcp.json, none when null. */
export function hostedProject({ merged = configWith(), local = merged ?? configWith(), working = local, mcp = ROADMAP_MCP } = {}) {
  const { root, stateDir } = mainFolder();
  committedConfigs(root, { origin: merged, local });
  writeConfig(root, working);
  if (mcp !== null) writeFiles(root, { '.mcp.json': mcp });
  return {
    root,
    stateDir,
    built: join(stateDir, 'session-settings.json'),
    hostSession: async (...args) => {
      openProject(root);
      return runStep('host-session', { root, stateDir }, args);
    },
  };
}
